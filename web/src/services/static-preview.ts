import { parse, type DefaultTreeAdapterMap } from 'parse5';
import postcss, { type ChildNode } from 'postcss';
import { validateProject, validProjectPath, type SourceProject } from './project.ts';

/** For use with an iframe that has sandbox="" (no permissions) and referrerPolicy="no-referrer". */
export const STATIC_PREVIEW_CSP = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; media-src 'none'; connect-src 'none'; object-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";
type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];

const permitted = new Set('a abbr address article aside b bdi bdo blockquote br button caption cite code col colgroup dd del details dfn div dl dt em fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr i img input ins kbd label legend li main mark menu meter nav ol optgroup option p picture pre progress q rp rt ruby s samp section select small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul var wbr'.split(' '));
const voidTags = new Set('br col hr img input wbr'.split(' '));
const excluded = new Set('script noscript iframe frame frameset object embed applet svg math template canvas video audio source track portal fencedframe meta base link style head title'.split(' '));
const globallyAllowed = new Set('id class title style lang dir role hidden tabindex'.split(' '));
const perTag: Record<string, Set<string>> = {
  img: new Set(['alt','width','height','src']),
  col: new Set(['span']), colgroup: new Set(['span']),
  td: new Set(['colspan','rowspan']), th: new Set(['colspan','rowspan','scope']),
  ol: new Set(['start','reversed','type']), li: new Set(['value']),
  details: new Set(['open']), time: new Set(['datetime']),
  meter: new Set(['value','min','max','low','high','optimum']),
  progress: new Set(['value','max']),
  input: new Set(['type','placeholder','value','checked','min','max','step']),
  button: new Set(['type']), textarea: new Set(['placeholder','rows','cols']),
  option: new Set(['selected','value']),
};
function textEscape(input: string): string {
  return input.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function attrEscape(input: string): string {
  return textEscape(input).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function isElement(node: Node): node is Element {
  return 'tagName' in node;
}
function getAttr(node: Element, name: string): string | undefined {
  return node.attrs.find(a => a.name === name && !a.namespace)?.value;
}
function safeRaster(value: string): boolean {
  return /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value);
}
// Parse CSS without creating a browser stylesheet. Reconstruct an intentionally small,
// static subset so no CSS URL can reach the browser even if a policy is ignored.
const safeFunctions=new Set('rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix calc min max clamp var env round mod rem abs sign hypot pow sqrt exp log sin cos tan asin acos atan atan2 linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient translate translatex translatey translatez translate3d scale scalex scaley scalez scale3d rotate rotatex rotatey rotatez rotate3d skew skewx skewy matrix matrix3d perspective cubic-bezier steps linear repeat minmax fit-content blur brightness contrast grayscale hue-rotate invert opacity saturate sepia drop-shadow inset circle ellipse polygon path counter counters symbols'.split(' '));
function safeCssValue(value: string): boolean {
  if (/[\\@{};<>]|\/\*|(?:https?|ftp|file|data|blob):|\/\//i.test(value)) return false;
  for (const match of value.matchAll(/([a-z_-][a-z0-9_-]*)\s*\(/gi)) if (!safeFunctions.has(match[1].toLowerCase())) return false;
  return true;
}
function cssNodes(nodes: ChildNode[], inline = false): string {
  let output='';
  for(const node of nodes){
    if(node.type==='decl'){
      if(!/^(?:--)?[a-z_-][a-z0-9_-]*$/i.test(node.prop)||!safeCssValue(node.value)||/^(?:behavior|-moz-binding)$/i.test(node.prop)) continue;
      output+=node.prop+':'+node.value+(node.important?'!important':'')+';';
    } else if(!inline && node.type==='rule'){
      if(/[\\@{};<>]|\/\*/.test(node.selector))continue;
      output+=node.selector+'{'+cssNodes(node.nodes||[])+'}';
    } else if(!inline && node.type==='atrule' && node.nodes && /^(?:media|supports|container|layer|keyframes|-webkit-keyframes)$/i.test(node.name)&&safeCssValue(node.params)){
      output+='@'+node.name+' '+node.params+'{'+cssNodes(node.nodes||[])+'}';
    }
  }
  return output;
}
function sanitizeCss(css:string,inline=false):string {
  try{
    const root=postcss.parse(inline?'x{'+css+'}':css,{from:undefined});
    if(inline){
      const first=root.nodes[0];
      return root.nodes.length===1&&first.type==='rule'&&first.selector==='x'?cssNodes(first.nodes||[],true):'';
    }
    return cssNodes(root.nodes);
  }catch{return '';}
}
function attrs(node: Element, tag: string): string {
  const values: string[] = [];
  for (const attr of node.attrs) {
    const {name,value} = attr;
    if (attr.namespace || !(globallyAllowed.has(name) || /^aria-[a-z-]+$/.test(name) || /^data-[a-z0-9_.-]+$/.test(name) || perTag[tag]?.has(name))) continue;
    // The root element precedes CSP; never let its attributes initiate a request.
    if (tag === 'html' && name === 'style') continue;
    if (name === 'src' && !(tag === 'img' && safeRaster(value))) continue;
    if (name === 'type' && tag === 'input' && !/^(?:text|email|number|password|checkbox|radio|search|tel|url|color|date|range)$/i.test(value)) continue;
    if (name === 'type' && tag === 'button') continue;
    const sanitized = name === 'style' ? sanitizeCss(value,true) : value;
    if (name === 'style' && !sanitized) continue;
    values.push(` ${name}="${attrEscape(sanitized)}"`);
  }
  // No active submission, dialogs, selection uploads, or interactive form inputs.
  if (tag === 'button') values.push(' type="button" disabled');
  if (['input','select','textarea','option'].includes(tag)) values.push(' disabled');
  return values.join('');
}
function children(node: Node): Node[] {
  return 'childNodes' in node ? node.childNodes : [];
}
function rawText(node: Node): string {
  if (node.nodeName === '#text' && 'value' in node) return node.value;
  return children(node).map(rawText).join('');
}
function localCssPath(htmlPath: string, href: string): string | null {
  if (!href || href.startsWith('/') || /[\\:?#%]/.test(href)) return null;
  const path = htmlPath.split('/').slice(0,-1);
  for (const segment of href.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!path.length) return null;
      path.pop();
    } else path.push(segment);
  }
  const result = path.join('/');
  return validProjectPath(result) && /\.css$/i.test(result) ? result : null;
}
/**
 * Produces a static HTML/CSS document from validated source text without inserting any
 * original markup into the application DOM. The parser is pure JS and cannot fetch URLs.
 * Scripts, linked documents, external links, navigation and forms are never active.
 */
export function createStaticPreview(project: SourceProject, htmlPath: string): string {
  const valid = validateProject(project);
  if (!/\.html?$/i.test(htmlPath)) throw new Error('Static preview is available only for HTML files.');
  const source = valid.files.find(f => f.path === htmlPath);
  if (!source) throw new Error('Select an HTML file in the project.');
  const doc = parse(source.content, { scriptingEnabled: false });
  const styles: string[] = [];
  let title = valid.name;
  let htmlAttrs = '';
  let bodyAttrs = '';
  let body = '';
  let cssSize = 0;
  const addStyle = (css: string, media?: string) => {
    // Bound stylesheet expansion from repeated local link elements.
    if (cssSize + css.length > 512 * 1024 || styles.length >= 64) return;
    cssSize += css.length;
    // Prevent raw-text closing tag injection. CSP also forbids remote CSS loads.
    const safe = sanitizeCss(css);
    // Media attributes are optional; restrict their grammar before embedding.
    const query = media && /^[\w\s():.,/-]+$/.test(media) ? media : '';
    styles.push(query ? `@media ${query}{\n${safe}\n}` : safe);
  };
  function collect(node: Node): void {
    if (isElement(node)) {
      if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
      const tag = node.tagName;
      if (tag === 'title') { title = rawText(node).slice(0,300) || title; return; }
      if (tag === 'style') { addStyle(rawText(node),getAttr(node,'media')); return; }
      if (tag === 'link') {
        if ((getAttr(node,'rel') || '').toLowerCase().split(/\s+/).includes('stylesheet')) {
          const path = localCssPath(htmlPath,getAttr(node,'href') || '');
          const sheet = valid.files.find(f => f.path === path);
          if (sheet) addStyle(sheet.content,getAttr(node,'media'));
        }
        return;
      }
      if (tag === 'html') htmlAttrs = attrs(node,tag);
      else if (tag === 'body') {bodyAttrs = attrs(node,tag); body = children(node).map(render).join('');}
      if (excluded.has(tag) && tag !== 'head') return;
    }
    children(node).forEach(collect);
  }
  function render(node: Node): string {
    if (node.nodeName === '#text' && 'value' in node) return textEscape(node.value);
    if (!isElement(node) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return '';
    const tag = node.tagName;
    if (excluded.has(tag)) return '';
    if (tag === 'form') return '<div' + attrs(node,'div') + '>' + children(node).map(render).join('') + '</div>';
    if (!permitted.has(tag)) return children(node).map(render).join('');
    const open = '<' + tag + attrs(node,tag) + '>';
    return voidTags.has(tag) ? open : open + children(node).map(render).join('') + '</' + tag + '>';
  }
  collect(doc);
  // Security policy is first, before any generated stylesheet, attributes or content.
  return '<!doctype html><html'+htmlAttrs+'><head><meta http-equiv="Content-Security-Policy" content="'+attrEscape(STATIC_PREVIEW_CSP)+'"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+textEscape(title)+'</title>'+styles.map(s=>'<style>'+s+'</style>').join('')+'</head><body'+bodyAttrs+'>'+body+'</body></html>';
}
