//! Fixed provider protocols; no arbitrary endpoint or renderer-side provider fetch.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, time::{Duration,Instant}};

pub type Result<T> = std::result::Result<T,String>;
const CATALOG_TTL:Duration=Duration::from_secs(120);
const MAX_MODELS:usize=1500;
pub const MAX_OUTPUT_TOKENS:u32=8192;
#[derive(Clone,Copy,Deserialize,Serialize,Debug,Hash,Eq,PartialEq)]
#[serde(rename_all="snake_case")]
pub enum Provider{Ollama,LmStudio,Openai,Anthropic,Deepseek}
impl Provider{
    pub fn name(self)->&'static str {match self{Self::Ollama=>"Ollama",Self::LmStudio=>"LM Studio",Self::Openai=>"OpenAI",Self::Anthropic=>"Claude / Anthropic",Self::Deepseek=>"DeepSeek"}}
    pub fn cloud(self)->bool{matches!(self,Self::Openai|Self::Anthropic|Self::Deepseek)}
    pub fn models_url(self)->&'static str{match self{
        Self::Ollama=>"http://127.0.0.1:11434/api/tags",Self::LmStudio=>"http://127.0.0.1:1234/v1/models",
        Self::Openai=>"https://api.openai.com/v1/models", Self::Anthropic=>"https://api.anthropic.com/v1/models",Self::Deepseek=>"https://api.deepseek.com/models"}}
    pub fn chat_url(self)->&'static str{match self{
        Self::Ollama=>"http://127.0.0.1:11434/api/chat",Self::LmStudio=>"http://127.0.0.1:1234/v1/chat/completions",
        Self::Openai=>"https://api.openai.com/v1/chat/completions",Self::Anthropic=>"https://api.anthropic.com/v1/messages",Self::Deepseek=>"https://api.deepseek.com/chat/completions"}}
}
#[derive(Deserialize,Serialize,Clone)]
pub struct Message{pub role:String,pub content:String}
pub fn validate_messages(messages:&[Message])->Result<()> {
    if messages.is_empty()||messages.len()>40||messages.iter().map(|m|m.content.len()).sum::<usize>()>512*1024||
        messages.iter().any(|m|!matches!(m.role.as_str(),"user"|"assistant"|"system"))||!messages.iter().any(|m|m.role=="user"){
        return Err("Conversation is invalid or too large; start a fresh thread".into());
    } Ok(())
}
fn valid_model_id(id:&str)->bool{!id.trim().is_empty()&&id.len()<=512&&!id.chars().any(|c|c.is_control())}
pub fn build_body(provider:Provider,model:&str,messages:&[Message],structured:bool)->Result<Value>{
    validate_messages(messages)?;
    if !valid_model_id(model){return Err("Invalid model identifier".into());}
    match provider{
        Provider::Ollama=>{
            let mut body=json!({"model":model,"messages":messages,"stream":false,"options":{"num_predict":MAX_OUTPUT_TOKENS}});
            if structured{body["format"]=json!("json");}
            Ok(body)
        }
        Provider::Anthropic=>{
            let system=messages.iter().filter(|m|m.role=="system").map(|m|m.content.as_str()).collect::<Vec<_>>().join("\n\n");
            let mut turns=messages.iter().filter(|m|m.role!="system").cloned().collect::<Vec<_>>();
            // Claude expects conversation to start with a user turn. Trimming a frontend
            // history window can otherwise leave a bare assistant response first.
            while turns.first().is_some_and(|m|m.role=="assistant"){turns.remove(0);}
            let mut body=json!({"model":model,"messages":turns,"max_tokens":MAX_OUTPUT_TOKENS,"stream":false});
            if !system.is_empty(){body["system"]=json!(system);}
            // Native JSON mode cannot be assumed for every discovered Claude model.
            // Build-plan system prompt instructs JSON; renderer strictly validates it.
            Ok(body)
        }
        _=>{
            let mut body=json!({"model":model,"messages":messages,"stream":false});
            if provider==Provider::Openai{body["max_completion_tokens"]=json!(MAX_OUTPUT_TOKENS);}
            else{body["max_tokens"]=json!(MAX_OUTPUT_TOKENS);}
            // Not every listed cloud/local model supports JSON response_format, so only
            // enable the documented DeepSeek JSON object mode; never retry on another model.
            if structured&&provider==Provider::Deepseek{body["response_format"]=json!({"type":"json_object"});}
            Ok(body)
        }
    }
}
pub struct ModelPage{pub models:Vec<String>,pub next:Option<String>}
pub fn parse_models(provider:Provider,value:&Value)->Result<ModelPage>{
    let (key,id_key)=if provider==Provider::Ollama{("models","name")}else{("data","id")};
    let entries=value.get(key).and_then(Value::as_array).ok_or("Provider returned an unrecognized model catalog")?;
    if entries.len()>MAX_MODELS{return Err("Provider model catalog exceeds the limit".into());}
    let models=entries.iter().filter_map(|entry|{
        let id=entry.get(id_key).and_then(Value::as_str)?;
        if !valid_model_id(id){return None;}
        // Ollama can proxy remote models through a localhost server. This app's
        // Ollama mode is local-only: suppress known remote model tags/metadata.
        if provider==Provider::Ollama{
            let lower=id.to_ascii_lowercase();
            if lower.ends_with(":cloud")||lower.ends_with("-cloud")||lower.contains(":cloud-")
                ||["remote_model","remote_host"].iter().any(|f|entry.get(*f).and_then(Value::as_str).is_some_and(|s|!s.is_empty())){
                return None;
            }
        }
        Some(id.to_owned())
    }).collect::<Vec<_>>();
    let next=if provider==Provider::Anthropic&&value.get("has_more").and_then(Value::as_bool)==Some(true){
        Some(value.get("last_id").and_then(Value::as_str).filter(|id|valid_model_id(id)).ok_or("Invalid Claude pagination cursor")?.to_owned())
    }else{None};
    Ok(ModelPage{models,next})
}
pub fn collect_models(provider:Provider,mut fetch:impl FnMut(Option<&str>)->Result<Value>)->Result<Vec<String>>{
    let mut all=Vec::new();let mut cursor:Option<String>=None;let mut cursors=std::collections::HashSet::new();
    for _ in 0..15{
        let page=parse_models(provider,&fetch(cursor.as_deref())?)?;
        all.extend(page.models);
        if all.len()>MAX_MODELS{return Err("Provider model catalog exceeds the limit".into());}
        if let Some(next)=page.next{
            if !cursors.insert(next.clone()){return Err("Provider returned repeated model-list pagination".into());}
            cursor=Some(next);
        }else{all.sort();all.dedup();return Ok(all)}
    }
    Err("Provider model catalog pagination exceeded the limit".into())
}
pub fn parse_response(provider:Provider,value:&Value,structured:bool)->Result<String>{
    let (text,truncated,refused)=match provider{
        Provider::Ollama=>(value.pointer("/message/content").and_then(Value::as_str).unwrap_or("").to_owned(),value.get("done_reason").and_then(Value::as_str)==Some("length"),false),
        Provider::Anthropic=>{
            let text=value.get("content").and_then(Value::as_array).into_iter().flatten()
                .filter(|b|b.get("type").and_then(Value::as_str)==Some("text")).filter_map(|b|b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n");
            (text,value.get("stop_reason").and_then(Value::as_str)==Some("max_tokens"),value.get("stop_reason").and_then(Value::as_str)==Some("refusal"))
        },
        _=>{
            let reason=value.pointer("/choices/0/finish_reason").and_then(Value::as_str);
            let refusal=value.pointer("/choices/0/message/refusal").and_then(Value::as_str).is_some_and(|s|!s.is_empty());
            (value.pointer("/choices/0/message/content").and_then(Value::as_str).unwrap_or("").to_owned(),reason==Some("length"),reason==Some("content_filter")||refusal)
        }
    };
    if refused{return Err(format!("{} declined or filtered the response.",provider.name()));}
    if text.trim().is_empty(){return Err(format!("{} returned no text. Ensure the selected exact model supports text chat.",provider.name()));}
    if truncated{
        if structured{return Err(format!("{} reached its output limit; no incomplete build plan was accepted. Ask for a smaller task.",provider.name()));}
        return Ok(format!("{text}\n\n[Response truncated by the provider's output token limit.]"));
    }
    Ok(text)
}
#[derive(Default)]
pub struct ProviderStore{
    keys:HashMap<Provider,String>,revision:HashMap<Provider,u64>,catalog:HashMap<Provider,(Instant,Vec<String>)>
}
impl ProviderStore{
    pub fn has_key(&self,p:Provider)->bool{self.keys.contains_key(&p)}
    pub fn update_key(&mut self,p:Provider,key:Option<String>)->Result<()>{
        if !p.cloud(){return Err("API keys are supported only for cloud providers in this edition".into());}
        if let Some(key)=key{
            let key=key.trim();
            if key.len()<8||key.len()>4096||key.chars().any(|c|c.is_whitespace()||c.is_control()){return Err("API key has invalid length or whitespace".into());}
            self.keys.insert(p,key.to_owned());
        }else{self.keys.remove(&p);}
        let rev=self.revision.entry(p).or_default();*rev=rev.wrapping_add(1);self.catalog.remove(&p);Ok(())
    }
    pub fn credentials(&self,p:Provider)->Result<(Option<String>,u64)>{
        let key=self.keys.get(&p).cloned();
        if p.cloud()&&key.is_none(){return Err(format!("Enter your {} API key in Provider settings first.",p.name()));}
        Ok((key,*self.revision.get(&p).unwrap_or(&0)))
    }
    pub fn revision_matches(&self,p:Provider,rev:u64)->bool{*self.revision.get(&p).unwrap_or(&0)==rev}
    pub fn cached(&self,p:Provider)->Option<Vec<String>>{
        self.catalog.get(&p).filter(|(at,_)|at.elapsed()<CATALOG_TTL).map(|(_,v)|v.clone())
    }
    pub fn set_catalog(&mut self,p:Provider,revision:u64,models:Vec<String>)->Result<()>{
        if !self.revision_matches(p,revision){return Err("Provider configuration changed; refresh models".into());}
        self.catalog.insert(p,(Instant::now(),models));Ok(())
    }
    pub fn invalidate(&mut self,p:Provider,revision:u64){
        if self.revision_matches(p,revision){self.catalog.remove(&p);}
    }
}

#[derive(Clone,Copy,Debug,Deserialize,Serialize,PartialEq,Eq)]
#[serde(rename_all="snake_case")]
pub enum MediaKind{Speech,Image}
pub const MAX_MEDIA_BYTES:usize=8*1024*1024;
pub fn documented_image_model(model:&str)->bool{
    matches!(model,"gpt-image-2.6-flare"|"gpt-image-2.6-sunburst"|"gpt-image-2.5-flare"|"gpt-image-2.5-sunburst")
}
pub fn media_input(kind:MediaKind,text:&str)->Result<()>{
    let limit=if kind==MediaKind::Speech{4096}else{4000};
    if text.trim().is_empty()||text.chars().count()>limit||text.contains('\0'){return Err(format!("Enter 1–{limit} characters of non-empty text"))}Ok(())
}
pub fn ollama_has_speech(value:&Value)->bool{
    !["remote_model","remote_host"].iter().any(|k|value.get(*k).and_then(Value::as_str).is_some_and(|s|!s.is_empty()))&&
    value.get("capabilities").and_then(Value::as_array).is_some_and(|a|a.iter().any(|v|v.as_str()==Some("speech")))
}
pub fn pcm_to_wav(pcm:Vec<u8>)->Result<Vec<u8>>{
    if pcm.is_empty()||pcm.len()%2!=0||pcm.len()>MAX_MEDIA_BYTES-44||pcm.starts_with(b"RIFF"){return Err("Speech server returned invalid or oversized PCM audio".into())}
    let size=pcm.len() as u32;let mut wav=Vec::with_capacity(pcm.len()+44);
    wav.extend_from_slice(b"RIFF");wav.extend_from_slice(&(36+size).to_le_bytes());wav.extend_from_slice(b"WAVEfmt ");wav.extend_from_slice(&16u32.to_le_bytes());wav.extend_from_slice(&1u16.to_le_bytes());wav.extend_from_slice(&1u16.to_le_bytes());wav.extend_from_slice(&24000u32.to_le_bytes());wav.extend_from_slice(&48000u32.to_le_bytes());wav.extend_from_slice(&2u16.to_le_bytes());wav.extend_from_slice(&16u16.to_le_bytes());wav.extend_from_slice(b"data");wav.extend_from_slice(&size.to_le_bytes());wav.extend_from_slice(&pcm);Ok(wav)
}
pub fn decode_b64_image(text:&str)->Result<Vec<u8>>{
 if text.is_empty()||text.len()%4!=0||text.len()>MAX_MEDIA_BYTES*4/3+8{return Err("Invalid or oversized base64 image".into())}
 let value=|b:u8|match b{b'A'..=b'Z'=>Some(b-b'A'),b'a'..=b'z'=>Some(b-b'a'+26),b'0'..=b'9'=>Some(b-b'0'+52),b'+'=>Some(62),b'/'=>Some(63),_=>None};
 let mut out=Vec::with_capacity(text.len()/4*3);let chunks=text.as_bytes().chunks_exact(4);let total=text.len()/4;
 for (i,q) in chunks.enumerate(){
  let a=value(q[0]).ok_or("Invalid base64 image")?;let b=value(q[1]).ok_or("Invalid base64 image")?;
  out.push((a<<2)|(b>>4));
  if q[2]==b'=' {if q[3]!=b'='||i+1!=total||b&15!=0{return Err("Invalid base64 padding".into())}continue;}
  let c=value(q[2]).ok_or("Invalid base64 image")?;out.push((b<<4)|(c>>2));
  if q[3]==b'=' {if i+1!=total||c&3!=0{return Err("Invalid base64 padding".into())}continue;}
  let d=value(q[3]).ok_or("Invalid base64 image")?;out.push((c<<6)|d);
 }
 if out.len()>MAX_MEDIA_BYTES||out.len()<45||!out.starts_with(b"\x89PNG\r\n\x1a\n")||&out[8..12]!=13u32.to_be_bytes().as_slice()||&out[12..16]!=b"IHDR"||&out[16..20]!=1024u32.to_be_bytes().as_slice()||&out[20..24]!=1024u32.to_be_bytes().as_slice()||!out.ends_with(b"\0\0\0\0IEND\xaeB`\x82"){
  return Err("Image API did not return the expected bounded 1024 × 1024 PNG".into());
 }Ok(out)
}
#[cfg(feature="provider-http")]
pub mod http{
    use super::*;
    use reqwest::blocking::{Client,RequestBuilder,Response};
    use reqwest::header::{HeaderValue,AUTHORIZATION};
    use std::io::Read;
    fn client(p:Provider)->Result<Client>{
        let builder=Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5)).timeout(Duration::from_secs(300));
        // A cloud request must remain HTTPS even if a future endpoint is changed.
        let builder=if p.cloud(){builder.https_only(true)}else{builder};
        builder.build().map_err(|_|"Unable to initialize provider HTTP client".into())
    }
    fn authorize(request:RequestBuilder,p:Provider,key:Option<&str>)->Result<RequestBuilder>{
        if !p.cloud(){return Ok(request);}
        let raw=key.ok_or("Missing provider API key")?;
        if p==Provider::Anthropic{
            let mut value=HeaderValue::from_str(raw).map_err(|_|"Invalid API key header")?;value.set_sensitive(true);
            Ok(request.header("x-api-key",value).header("anthropic-version","2023-06-01"))
        }else{
            let mut value=HeaderValue::from_str(&format!("Bearer {raw}")).map_err(|_|"Invalid API key header")?;value.set_sensitive(true);
            Ok(request.header(AUTHORIZATION,value))
        }
    }
    fn fetch_json(response:Response,p:Provider,max:usize)->Result<Value>{
        let status=response.status();
        if !status.is_success(){
            let detail=match status.as_u16(){
                401|403=>"Authentication or permissions failed. Check the provider API key.",
                404=>"Model or endpoint was not found. Refresh models and choose a supported text-chat model.",
                402=>"Billing or provider balance is unavailable.",
                429=>"Rate limit or quota reached. Try later.",
                400|422=>"Provider rejected the request. The model may not support this chat format; try another listed text-chat model.",
                500..=599=>"Provider is temporarily unavailable.",
                300..=399=>"Redirects are blocked for security.",
                _=>"Provider request failed."
            };
            // Never echo remote error bodies: an upstream might quote request secrets.
            return Err(format!("{} HTTP {}: {detail}",p.name(),status.as_u16()));
        }
        let mut bytes=Vec::new();response.take((max+1) as u64).read_to_end(&mut bytes).map_err(|_|format!("Unable to read {} response",p.name()))?;
        if bytes.len()>max{return Err("Provider response exceeds size limit".into());}
        serde_json::from_slice(&bytes).map_err(|_|format!("{} returned malformed JSON",p.name()))
    }
    pub fn discover(p:Provider,key:Option<&str>)->Result<Vec<String>>{
        let c=client(p)?;
        collect_models(p,|cursor|{
            let mut req=c.get(p.models_url()).timeout(Duration::from_secs(20));
            if p==Provider::Anthropic{req=req.query(&[("limit","100")]);if let Some(cursor)=cursor{req=req.query(&[("after_id",cursor)]);}}
            let response=authorize(req,p,key)?.send().map_err(|_|if p.cloud(){format!("Could not connect to {} model API. Check your network.",p.name())}else{format!("{} local server is unavailable. Start its default loopback server first.",p.name())})?;
            fetch_json(response,p,1024*1024)
        })
    }
    pub fn send(p:Provider,key:Option<&str>,model:&str,messages:&[Message],structured:bool)->Result<String>{
        let body=build_body(p,model,messages,structured)?;
        let req=client(p)?.post(p.chat_url()).json(&body);
        let response=authorize(req,p,key)?.send().map_err(|_|format!("{} request failed or timed out. No alternate provider was called.",p.name()))?;
        let value=fetch_json(response,p,2*1024*1024)?;
        parse_response(p,&value,structured)
    }
    pub fn speech_supported(model:&str)->Result<bool>{
        if !valid_model_id(model){return Err("Invalid model identifier".into())}
        let req=client(Provider::Ollama)?.post("http://127.0.0.1:11434/api/show").timeout(Duration::from_secs(15)).json(&json!({"model":model}));
        let response=req.send().map_err(|_|"Ollama local capability check unavailable")?;
        Ok(ollama_has_speech(&fetch_json(response,Provider::Ollama,1024*1024)?))
    }
    pub fn generate_speech(model:&str,text:&str)->Result<Vec<u8>>{
        media_input(MediaKind::Speech,text)?;if !speech_supported(model)?{return Err("Selected installed Ollama model does not advertise speech generation. No audio was requested.".into())}
        let response=client(Provider::Ollama)?.post("http://127.0.0.1:11434/v1/audio/speech").json(&json!({"model":model,"input":text,"response_format":"pcm"})).send().map_err(|_|"Ollama speech request unavailable")?;
        let status=response.status();if !status.is_success(){return Err(format!("Ollama speech HTTP {}. This OS/model may not support speech.",status.as_u16()))}
        let mime=response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v|v.to_str().ok()).unwrap_or("").split(';').next().unwrap_or("").trim();
        if !matches!(mime,"audio/pcm"|"audio/l16"|"audio/L16"|"audio/raw"|"application/octet-stream"){return Err("Ollama did not return PCM audio".into())}
        let mut data=Vec::new();response.take(MAX_MEDIA_BYTES as u64).read_to_end(&mut data).map_err(|_|"Speech stream did not complete")?;pcm_to_wav(data)
    }
    pub fn generate_openai_image(key:&str,model:&str,prompt:&str)->Result<Vec<u8>>{
        media_input(MediaKind::Image,prompt)?;if !documented_image_model(model){return Err("This is not a supported exact GPT Image model".into())}
        let req=client(Provider::Openai)?.post("https://api.openai.com/v1/images/generations").json(&json!({"model":model,"prompt":prompt,"n":1,"size":"1024x1024","quality":"low","output_format":"png"}));
        let response=authorize(req,Provider::Openai,Some(key))?.send().map_err(|_|"Image generation failed or timed out; no retry or fallback was attempted")?;
        let data=fetch_json(response,Provider::Openai,12*1024*1024)?;
        decode_b64_image(data.pointer("/data/0/b64_json").and_then(Value::as_str).ok_or("Provider returned no image bytes")?)
    }
    #[cfg(test)] mod tests{
        use super::*;
        #[test] fn request_auth_is_provider_specific(){
            let c=Client::new();
            let req=authorize(c.get(Provider::Anthropic.models_url()),Provider::Anthropic,Some("test-fixture-key")).unwrap().build().unwrap();
            assert_eq!(req.headers()["x-api-key"],"test-fixture-key");
            assert_eq!(req.headers()["anthropic-version"],"2023-06-01");
            assert!(req.headers()["x-api-key"].is_sensitive());
            for p in [Provider::Openai,Provider::Deepseek]{
                let req=authorize(c.get(p.models_url()),p,Some("test-fixture-key")).unwrap().build().unwrap();
                assert_eq!(req.headers()["authorization"],"Bearer test-fixture-key");
                assert!(req.headers()["authorization"].is_sensitive());
            }
            for p in [Provider::Ollama,Provider::LmStudio]{
                let req=authorize(c.get(p.models_url()),p,Some("never-forward-this")).unwrap().build().unwrap();
                assert!(!req.headers().contains_key(AUTHORIZATION));
            }
        }
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    fn msgs()->Vec<Message>{vec![Message{role:"system".into(),content:"Return JSON".into()},Message{role:"user".into(),content:"Hello".into()}]}
    #[test]fn fixed_endpoints(){
        for p in [Provider::Ollama,Provider::LmStudio]{assert!(p.models_url().starts_with("http://127.0.0.1:"));assert!(!p.cloud());}
        for p in [Provider::Openai,Provider::Anthropic,Provider::Deepseek]{assert!(p.chat_url().starts_with("https://api."));assert!(p.cloud());}
        assert_eq!(Provider::Deepseek.chat_url(),"https://api.deepseek.com/chat/completions");
    }
    #[test]fn list_mock_exact_and_pages(){
        let list=collect_models(Provider::Ollama,|_|Ok(json!({"models":[{"name":"qwen:7b"},{"name":"qwen:7b"},{"name":"qwen:1b"},{"name":"qwen:cloud"},{"name":"gpt-oss:120b-cloud"},{"name":"alias:latest","remote_host":"ollama.com"}]}))).unwrap();
        assert_eq!(list,vec!["qwen:1b","qwen:7b"]);
        for p in [Provider::LmStudio,Provider::Openai,Provider::Deepseek]{
            let list=collect_models(p,|_|Ok(json!({"data":[{"id":"exact-model-tag"}]}))).unwrap();assert_eq!(list,vec!["exact-model-tag"]);
        }
        let mut calls=0;
        let list=collect_models(Provider::Anthropic,|cursor|{calls+=1;if calls==1{assert_eq!(cursor,None);Ok(json!({"data":[{"id":"claude-a"}],"has_more":true,"last_id":"claude-a"}))}else{assert_eq!(cursor,Some("claude-a"));Ok(json!({"data":[{"id":"claude-b"}],"has_more":false}))}}).unwrap();
        assert_eq!(list,vec!["claude-a","claude-b"]);
        assert!(collect_models(Provider::Anthropic,|_|Ok(json!({"data":[],"has_more":true,"last_id":"loop"}))).is_err());
    }
    #[test]fn payloads_and_mock_responses(){
        let a=build_body(Provider::Anthropic,"exact-claude",&msgs(),true).unwrap();assert_eq!(a["system"],"Return JSON");assert_eq!(a["messages"].as_array().unwrap().len(),1);assert_eq!(a["max_tokens"],MAX_OUTPUT_TOKENS);
        let o=build_body(Provider::Ollama,"qwen:7b",&msgs(),true).unwrap();assert_eq!(o["format"],"json");assert_eq!(o["model"],"qwen:7b");
        for p in [Provider::LmStudio,Provider::Openai,Provider::Deepseek]{
            let body=build_body(p,"exact",&msgs(),true).unwrap();assert_eq!(body["model"],"exact");assert_eq!(body["messages"].as_array().unwrap().len(),2);
            if p==Provider::Openai{assert_eq!(body["max_completion_tokens"],MAX_OUTPUT_TOKENS);}
            if p==Provider::Deepseek{assert_eq!(body["response_format"]["type"],"json_object");}
            assert_eq!(parse_response(p,&json!({"choices":[{"message":{"content":"hello"},"finish_reason":"stop"}]}),false).unwrap(),"hello");
        }
        assert_eq!(parse_response(Provider::Ollama,&json!({"message":{"content":"hello"}}),false).unwrap(),"hello");
        assert_eq!(parse_response(Provider::Anthropic,&json!({"content":[{"type":"thinking","thinking":"omit"},{"type":"text","text":"hello"}],"stop_reason":"end_turn"}),false).unwrap(),"hello");
        assert!(parse_response(Provider::Deepseek,&json!({"choices":[{"message":{"content":"{"},"finish_reason":"length"}]}),true).is_err());
    }
    #[test]fn media_validates_capability_and_real_pcm(){
      assert!(ollama_has_speech(&json!({"capabilities":["speech"]})));
      assert!(!ollama_has_speech(&json!({"capabilities":["completion"]})));
      assert!(!ollama_has_speech(&json!({"capabilities":["speech"],"remote_host":"example"})));
      let wav=pcm_to_wav(vec![1,0,2,0]).unwrap();assert_eq!(&wav[..4],b"RIFF");assert_eq!(&wav[24..28],&24000u32.to_le_bytes());assert_eq!(&wav[44..],&[1,0,2,0]);assert!(pcm_to_wav(vec![1]).is_err());
      assert!(documented_image_model("gpt-image-2.6-flare"));assert!(!documented_image_model("gpt-image-1.5"));
      assert!(decode_b64_image("PHNjcmlwdD4=").is_err());assert!(decode_b64_image("a===").is_err());assert!(media_input(MediaKind::Speech,"").is_err());
    }
    #[test]fn key_isolation_revocation_and_expiry(){
        let mut s=ProviderStore::default();assert!(s.credentials(Provider::Openai).is_err());
        s.update_key(Provider::Openai,Some("fixture-key-one".into())).unwrap();
        assert!(s.credentials(Provider::Anthropic).is_err());
        let rev=s.credentials(Provider::Openai).unwrap().1;
        s.set_catalog(Provider::Openai,rev,vec!["x".into()]).unwrap();assert!(s.cached(Provider::Openai).is_some());
        s.catalog.get_mut(&Provider::Openai).unwrap().0=Instant::now()-Duration::from_secs(121);assert!(s.cached(Provider::Openai).is_none());
        s.update_key(Provider::Openai,None).unwrap();assert!(!s.revision_matches(Provider::Openai,rev));assert!(s.set_catalog(Provider::Openai,rev,vec![]).is_err());assert!(!s.has_key(Provider::Openai));
    }
}
