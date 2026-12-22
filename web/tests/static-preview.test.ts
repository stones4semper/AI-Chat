import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'parse5';
import { createStaticPreview, STATIC_PREVIEW_CSP } from '../src/services/static-preview.ts';
import type { SourceProject } from '../src/services/project.ts';
const project = (content: string, files: SourceProject['files'] = []): SourceProject => ({version:1,name:'demo',files:[{path:'pages/index.html',content},...files]});
test('static preview inlines only local CSS, retains static markup and strips navigation',()=>{
  const preview=createStaticPreview(project('<html class="theme"><head><title>Demo</title><link rel="stylesheet" href="../shared.css"><link rel="stylesheet" href="https://invalid.example/x.css"></head><body class="page"><h1>Hello</h1><a href="next.html" target="_blank">Next</a><img src="/api/private" alt="image"><button onclick="alert(1)">go</button></body></html>',[{path:'shared.css',content:'h1 { color: teal }'},{path:'pages/next.html',content:'<h1>Next</h1>'}]),'pages/index.html');
  assert.match(preview,/<h1>Hello<\/h1>/); assert.match(preview,/h1\{color:teal;\}/);
  assert.match(preview,/<a>Next<\/a>/); assert.match(preview,/<button type="button" disabled>/);
  assert.match(preview,/<img alt="image">/); assert.match(preview,/<body class="page">/);
  assert.doesNotMatch(preview,/href=|onclick|invalid.example|api\/private|target=/);
  const doc=parse(preview);
  const html=doc.childNodes.find(x=>'tagName' in x && x.tagName==='html');
  assert(html && 'childNodes' in html);
  const head=html.childNodes.find(x=>'tagName' in x && x.tagName==='head');
  assert(head && 'childNodes' in head);
  const first=head.childNodes[0];
  assert('attrs' in first);
  assert.equal(first.attrs.find(a=>a.name==='content')?.value,STATIC_PREVIEW_CSP);
});
test('static preview cannot emit script/iframe/base/refresh, SVG, forms or external resources',()=>{
  const preview=createStaticPreview(project('<base href="https://evil.test"><meta http-equiv="refresh" content="0;url=https://evil.test"><link rel="preload" href="https://evil.test"><script>steal()</script><svg><a xlink:href="https://evil.test">bad</a></svg><iframe src="https://evil.test"></iframe><form action="https://evil.test"><input name="secret" formaction="https://evil.test"><button>submit</button></form><img srcset="https://evil.test 1x"><a href="javascript:evil()">safe text</a><style>h1{color:red}</style><img src="data:image/png;base64,AAAA">'),'pages/index.html');
  assert.doesNotMatch(preview,/<(?:script|svg|iframe|base|form)\b|http-equiv="refresh"|https:\/\/evil\.test|srcset=|formaction=|javascript:/i);
  assert.match(preview,/<input disabled>/); assert.match(preview,/<a>safe text<\/a>/);
  assert.match(preview,/data:image\/png;base64,AAAA/);
});
test('CSS closing-tag injection is contained and external CSS links are ignored',()=>{
  const preview=createStaticPreview(project('<link rel="stylesheet" href="../style.css"><link rel="stylesheet" href="../../outside.css"><link rel="stylesheet" href="//evil.test/a.css"><h1>Page</h1>',[{path:'style.css',content:'body::after{content:"</style><img src=https://evil.test>"}'}]),'pages/index.html');
  assert.equal((preview.match(/<\/style>/g)||[]).length,1);
  assert.doesNotMatch(preview,/<img src=|<\/style><img/);
  assert.match(preview,/body::after\{\}/);
});
test('root inline stylesheet is removed so no generated styles precede CSP',()=>{
  const preview=createStaticPreview(project('<html style="background:url(https://invalid.example/image)"><body style="background:red">ok</body>'),'pages/index.html');
  assert.doesNotMatch(preview,/invalid.example|<html style=/);
  assert.match(preview,/<body style="background:red;">ok/);
});
test('CSS imports, remote URLs, obfuscated URL functions and image-set never enter preview',()=>{
  const preview=createStaticPreview(project('<link rel="stylesheet" href="../style.css"><p style="background:url(https://evil.test/a);color:red">Hello</p>', [{path:'style.css',content:'@import url(https://evil.test/a);@font-face{font-family:x;src:url(x)} p {background-image:image-set("x" 1x); color:blue; --remote: u\\72l(x); transform:rotate(10deg)}'}]), 'pages/index.html');
  assert.doesNotMatch(preview,/evil.test|image-set|@import|@font-face|--remote|\\72l/);
  assert.match(preview,/color:red;/); assert.match(preview,/color:blue;transform:rotate\(10deg\);/);
});
test('invalid generated paths and non-HTML selected source are rejected',()=>{
  assert.throws(()=>createStaticPreview(project('<h1>Hi</h1>'),'pages/missing.html'),/Select/);
  assert.throws(()=>createStaticPreview(project('<h1>Hi</h1>'),'pages/main.js'),/only for HTML/);
  assert.throws(()=>createStaticPreview(project('<h1>Hi</h1>',[{path:'../escape.css',content:'x'}]),'pages/index.html'),/unsafe/);
});
