// Public web UI served at / — try resolve/search/mirrors in the browser.

export const PAGE = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sci-Hub MCP — جرّب بنفسك</title>
<style>
body{font-family:system-ui,sans-serif;background:#82C2E8;color:#0b3a63;margin:0;padding:24px}
main{max-width:720px;margin:auto;background:#fff;border-radius:16px;padding:24px}
h1{margin:0 0 4px;color:#0F4E82} p{margin:4px 0 16px}
input{width:100%;box-sizing:border-box;padding:12px;border:2px solid #0F4E82;border-radius:10px;font-size:16px;direction:ltr;text-align:left}
.row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
button{background:#0F4E82;color:#fff;border:0;border-radius:10px;padding:12px 18px;font-size:15px;cursor:pointer}
button.ghost{background:#e8f2fa;color:#0F4E82}
pre{background:#0b3a63;color:#e8f2fa;border-radius:10px;padding:14px;overflow:auto;direction:ltr;text-align:left;white-space:pre-wrap;word-break:break-all}
a.pdf{display:inline-block;background:#EBB84A;color:#0b3a63;font-weight:700;border-radius:10px;padding:12px 18px;text-decoration:none;margin-top:10px}
</style></head><body><main>
<h1>Sci-Hub MCP</h1>
<p>الصق DOI أو عنوان بحث أو رابط مقال، وجرّب الحل مباشرة. أو ابحث بالكلمات أولاً لتلقى الـ DOI.</p>
<input id="q" placeholder="10.1038/nature12373">
<div class="row">
<button onclick="run('scihub_resolve',{identifier:q.value})">حلّ واجلب PDF</button>
<button class="ghost" onclick="run('scihub_search',{query:q.value,limit:5})">بحث CrossRef</button>
<button class="ghost" onclick="run('scihub_mirrors',{})">فحص المرايا</button>
</div>
<div id="out"></div>
<script>
const q=document.getElementById('q'),out=document.getElementById('out');
async function run(name,args){
  out.innerHTML='<p>جارٍ التنفيذ…</p>';
  try{
    const r=await fetch('/mcp',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});
    const d=await r.json();
    const data=d.result?.structuredContent||d;
    let html='';
    if(data.pdfUrl)html+='<a class="pdf" target="_blank" href="'+data.pdfUrl+'">فتح PDF</a>';
    if(data.manualLinks)html+=data.manualLinks.map(u=>'<div><a target="_blank" href="'+u+'">'+u+'</a></div>').join('');
    if(data.results)html+=data.results.map(x=>'<div><a href="#" onclick="q.value=\\''+x.doi+'\\';return false">'+x.doi+'</a> — '+(x.title||'')+'</div>').join('');
    out.innerHTML=html+'<pre>'+JSON.stringify(data,null,2).replace(/</g,'&lt;')+'</pre>';
  }catch(e){out.innerHTML='<pre>'+e+'</pre>'}
}
q.addEventListener('keydown',e=>{if(e.key==='Enter')run('scihub_resolve',{identifier:q.value})});
</script></main></body></html>`;

