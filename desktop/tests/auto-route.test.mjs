import {test} from "node:test";import assert from "node:assert/strict";import {autoPrompt,validateAutoRoute} from "../src/auto-route.mjs";
test("strict ordinary, build, ambiguity and safe typed system routes",()=>{
 assert.deepEqual(validateAutoRoute('{"route":"chat","reply":"Hello!"}'),{route:"chat",reply:"Hello!"});
 assert.equal(validateAutoRoute('{"route":"build","reply":"Create the application"}').route,"build");
 assert.equal(validateAutoRoute('{"route":"clarify","reply":"Which project?"}').route,"clarify");
 assert.deepEqual(validateAutoRoute('{"route":"system","plan":{"summary":"Check before update","tasks":["check_vscode","update_vscode"]}}').plan.tasks,["check_vscode","update_vscode"]);
});
test("malformed routes, arbitrary commands, unknown system IDs and overfilled payloads are refused",()=>{
 for(const data of [{route:"execute",command:"sh"},{route:"build",reply:"x",files:[]},{route:"chat",reply:"x",commands:["npm_build"]},{route:"system",plan:{summary:"x",tasks:["sudo"]}},{route:"system",plan:{summary:"x",tasks:["install_metasploit"]}},{route:"system",plan:{summary:"x",tasks:[{task:"install_php",args:["--force"]}]}}])assert.throws(()=>validateAutoRoute(JSON.stringify(data)));
 assert.throws(()=>validateAutoRoute("not JSON"));assert.throws(()=>validateAutoRoute('{"route":"clarify","reply":""}'));
});
test("router context only supplies workspace boolean and tells model not to auto-run",()=>{
 assert.match(autoPrompt(false),/Workspace currently selected: no/);assert.match(autoPrompt(true),/Workspace currently selected: yes/);assert.match(autoPrompt(false),/never execute anything/i);assert.match(autoPrompt(false),/asking how to do something/i);
});
test("manual shortcuts are one-shot hints and ordinary questions still use chat route",()=>{
 const system=autoPrompt(false,"system");
 assert.match(system,/latest user message controls intent/i);assert.match(system,/Shortcut hint: system/);
 assert.equal(validateAutoRoute('{"route":"chat","reply":"World War Two had multiple causes."}').route,"chat");
 assert.equal(validateAutoRoute('{"route":"build","reply":"Build the company website"}').route,"build");
});
test("actual media intent is only a review proposal, unsupported kind and extra parameters fail",()=>{
 assert.deepEqual(validateAutoRoute('{"route":"media","kind":"speech","prompt":"Narrate this."}'),{route:"media",kind:"speech",prompt:"Narrate this."});
 assert.throws(()=>validateAutoRoute('{"route":"media","kind":"music","prompt":"Make music"}'));assert.throws(()=>validateAutoRoute('{"route":"media","kind":"image","prompt":"x","url":"https://unexpected.example"}'));
 assert.match(autoPrompt(false),/story or description use ordinary written chat\/artifact/);
});
