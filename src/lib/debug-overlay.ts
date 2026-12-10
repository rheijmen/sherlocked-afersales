// On-screen diagnostics for a tablet whose screen stays blank (tablets stream, 2026-12-10).
// Opened with ?debug=1 only. Plain ES5 on purpose: it must run on a browser that cannot run the
// app itself (old iPad Safari), before any bundle loads. It shows JavaScript errors, scripts and
// stylesheets that failed to load, and which newer browser features are missing. Nothing is sent
// anywhere and no secret or personal data is read.
export const DEBUG_OVERLAY_SCRIPT = `(function(){
try{
if(!/[?&]debug=1(&|$)/.test(location.search))return;
var box=document.createElement('pre');
box.id='aftersales-debug';
box.setAttribute('style','position:fixed;left:0;right:0;bottom:0;max-height:60%;overflow:auto;margin:0;padding:10px 12px;z-index:2147483647;background:#fff;color:#000;font:13px/1.4 Menlo,monospace;white-space:pre-wrap;word-break:break-all;border-top:3px solid #c00;-webkit-user-select:text;user-select:text');
var lines=[];
function show(s){lines.push(s);box.textContent=lines.join('\\n');}
function attach(){if(!box.parentNode)document.documentElement.appendChild(box);}
attach();
show('DEBUG '+new Date().toISOString());
show('UA: '+navigator.userAgent);
show('URL: '+location.href);
function probe(name,fn){var ok;try{ok=!!fn();}catch(e){ok=false;}return (ok?'ok   ':'MISSING ')+name;}
var p=[];
p.push(probe('class static block',function(){new Function('class A{static{}}');return true;}));
p.push(probe('regex lookbehind',function(){new RegExp('(?<=a)b');return true;}));
p.push(probe('optional chaining',function(){new Function('var a={};return a?.b??1');return true;}));
p.push(probe('class private fields',function(){new Function('class A{#x=1;static y=2;#m(){}}');return true;}));
p.push(probe('logical assignment',function(){new Function('var a;a??=1;a||=2');return true;}));
p.push(probe('async/await',function(){new Function('async function f(){await 1}');return true;}));
p.push(probe('top-level features: globalThis',function(){return typeof globalThis==='object';}));
p.push(probe('Array.prototype.at',function(){return [].at;}));
p.push(probe('Object.hasOwn',function(){return Object.hasOwn;}));
p.push(probe('structuredClone',function(){return typeof structuredClone==='function';}));
p.push(probe('crypto.randomUUID',function(){return crypto.randomUUID;}));
p.push(probe('fetch',function(){return typeof fetch==='function';}));
p.push(probe('ReadableStream',function(){return typeof ReadableStream==='function'&&new ReadableStream({start:function(){}});}));
p.push(probe('TransformStream',function(){return typeof TransformStream==='function';}));
p.push(probe('TextDecoderStream',function(){return typeof TextDecoderStream==='function';}));
p.push(probe('WeakRef',function(){return typeof WeakRef==='function';}));
p.push(probe('MessageChannel',function(){return typeof MessageChannel==='function';}));
p.push(probe('queueMicrotask',function(){return typeof queueMicrotask==='function';}));
p.push(probe('AbortController',function(){return typeof AbortController==='function';}));
p.push(probe('localStorage',function(){localStorage.setItem('aftersales:debugprobe','1');localStorage.removeItem('aftersales:debugprobe');return true;}));
p.push(probe('cookies enabled',function(){return navigator.cookieEnabled;}));
p.push(probe('serviceWorker',function(){return 'serviceWorker' in navigator;}));
p.push(probe('CSS flex gap / aspect-ratio',function(){return CSS.supports('aspect-ratio','1/1');}));
p.push(probe('CSS max()/env()',function(){return CSS.supports('padding-top','max(1px,env(safe-area-inset-top))');}));
show(p.join('\\n'));
window.addEventListener('error',function(e){
 var t=e.target;
 if(t&&t!==window&&(t.src||t.href)){show('LOAD FAILED: <'+String(t.tagName).toLowerCase()+'> '+(t.src||t.href));return;}
 show('ERROR: '+e.message+'\\n  at '+e.filename+':'+e.lineno+':'+e.colno+(e.error&&e.error.stack?'\\n  '+String(e.error.stack).slice(0,600):''));
},true);
window.addEventListener('unhandledrejection',function(e){var r=e.reason;show('PROMISE: '+(r&&(r.stack||r.message)||String(r)).slice(0,600));});
var ce=console.error;console.error=function(){try{show('console.error: '+Array.prototype.slice.call(arguments).map(function(a){return a&&(a.stack||a.message)||String(a);}).join(' ').slice(0,600));}catch(x){}return ce.apply(console,arguments);};
function later(ms){setTimeout(function(){
 var sc=document.scripts,n=0,i;for(i=0;i<sc.length;i++)if(sc[i].src)n++;
 var txt=(document.body&&document.body.innerText||'').replace(/\\s+/g,' ');
 var el=document.querySelector('.login,.app,.center');
 var cs=el?getComputedStyle(el):null;
 show('--- after '+ms/1000+' s: scripts '+n+', stylesheets '+document.styleSheets.length+', readyState '+document.readyState+', viewport '+innerWidth+'x'+innerHeight);
 show('    body background '+getComputedStyle(document.body).backgroundColor+', first block '+(el?el.className+' '+el.offsetWidth+'x'+el.offsetHeight+' display '+cs.display+' color '+cs.color:'none'));
 show('    page text: '+(txt.replace(box.textContent.replace(/\\s+/g,' '),'').slice(0,160)||'(none)'));
 show('    next data: '+(window.__next_f?'__next_f '+window.__next_f.length:'no __next_f')+');
},ms);}
later(3000);later(10000);
}catch(e){try{document.title='debug failed: '+e.message;}catch(x){}}
})();`;
