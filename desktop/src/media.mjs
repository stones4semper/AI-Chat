export const MAX_MEDIA_BYTES=8*1024*1024;
export function validateMediaBytes(kind,raw){
 const bytes=raw instanceof ArrayBuffer?new Uint8Array(raw):raw instanceof Uint8Array?raw:null;
 if(!bytes||bytes.byteLength>MAX_MEDIA_BYTES)throw new Error("Invalid or oversized media response");
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(kind==="speech"){
  if(bytes.length<46||String.fromCharCode(...bytes.slice(0,4))!=="RIFF"||String.fromCharCode(...bytes.slice(8,12))!=="WAVE"||view.getUint32(4,true)!==bytes.length-8||view.getUint16(20,true)!==1||view.getUint16(22,true)!==1||view.getUint32(24,true)!==24000||view.getUint16(34,true)!==16||view.getUint32(40,true)!==bytes.length-44)throw new Error("Provider did not return a bounded valid WAV");
  return {bytes,mime:"audio/wav",extension:"wav"};
 }
 if(kind==="image"){
  if(bytes.length<45||[137,80,78,71,13,10,26,10].some((b,i)=>bytes[i]!==b)||view.getUint32(16)!==1024||view.getUint32(20)!==1024)throw new Error("Provider did not return the requested PNG");
  return {bytes,mime:"image/png",extension:"png"};
 }
 throw new Error("No video generation adapter is available");
}
