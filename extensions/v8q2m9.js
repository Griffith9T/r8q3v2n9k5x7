// Nana TV WordPress scraper adapter for Hibiki.
// Uses the same three catalogue sites and HTML/player extraction approach as NANA TV.
var SOURCE_ID = "v8q2m9";
var SOURCE_SITES = [
  "https://www.f2mflix.top",
  "https://www.oldtowns.top",
  "https://www.film2med.top"
];
var UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36";
var MEDIA_EXT = [".m3u8",".mpd",".mp4",".m4v",".webm",".mkv",".mov",".avi",".ts",".flv"];
var titleCache = {};
var episodeCache = {};

function S(v) { return v === null || v === undefined ? "" : String(v); }
function abs(el, attr) { return S(el.absUrl(attr)); }
function get(url, referer) {
  var r = fetch(url, { method:"GET", headers:{
    "User-Agent":UA, "Accept":"text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language":"fa-IR,fa;q=0.9,en-US;q=0.7", "Referer":referer || url,
    "Cache-Control":"no-cache"
  }});
  if (!r || r.ok === false || (Number(r.status||0) >= 400)) throw new Error("HTTP " + S(r && r.status));
  return S(r.body);
}
function parse(url, referer) { return Jsoup.parse(get(url,referer),url); }
function bodyOf(doc) {
  var b=doc.selectFirst(".entry-content, .post-content, .td-post-content, .article-content, article, main");
  return b || doc.body();
}
function textOf(el, selectors) {
  var x=el.selectFirst(selectors);
  return x ? S(x.text()).trim() : "";
}
function guessType(title, meta, url) {
  var v=(title+" "+meta+" "+url).toLowerCase();
  if (/سریال|مینی سریال|فصل|قسمت|اپیزود|series|season|episode|tv.?show|s\d{1,2}e\d{1,2}|\d{1,2}x\d{1,2}/i.test(v)) return "series";
  return "movie";
}
function pageCards(doc, site) {
  var cards=doc.select("article, .post-item, .movie-item, .film-item, .item, .type-post");
  var out=[], seen={};
  if (cards.size()===0) cards=doc.select("a[href]");
  for(var i=0;i<cards.size();i++) {
    var n=cards.get(i);
    var a=n.tagName()==="a" ? n : n.selectFirst("h1 a[href],h2 a[href],h3 a[href],.entry-title a[href],.post-title a[href],.title a[href],a[href]");
    if(!a) continue;
    var url=abs(a,"href");
    if(!/^https?:\/\//i.test(url) || url===site+"/" || url===site) continue;
    var title=textOf(n,"h1,h2,h3,.entry-title,.post-title,.title") || S(a.text()).trim();
    if(title.length<2 || seen[url]) continue;
    var image=n.selectFirst("img[data-src],img[data-lazy-src],img[src]");
    var poster=image ? (image.hasAttr("data-src")?abs(image,"data-src"):(image.hasAttr("data-lazy-src")?abs(image,"data-lazy-src"):abs(image,"src"))) : "";
    var meta=S(n.className())+" "+S(n.text())+" "+url;
    var kind=guessType(title,meta,url);
    var desc=textOf(n,".entry-summary,.excerpt,.description,p");
    var record={id:site+"|"+url, url:url, site:site, title:title, poster:poster, description:desc, category:kind};
    seen[url]=true; out.push(record); titleCache[record.id]=record;
  }
  return out;
}
function listing(site, query, page) {
  var url;
  if(query) url=site+"/?s="+encodeURIComponent(query);
  else url=page<=1?site+"/":site+"/page/"+page+"/";
  return pageCards(parse(url,site+"/"),site);
}
function allRecords(query, offset, limit) {
  var out=[], errors=[];
  for(var s=0;s<SOURCE_SITES.length;s++) {
    var site=SOURCE_SITES[s], success=false;
    for(var p=1;p<= (query?1:3);p++) {
      try {
        var rows=listing(site,query,p); success=true;
        for(var i=0;i<rows.length;i++) out.push(rows[i]);
        if(rows.length===0) break;
      } catch(e) { errors.push(site+": "+S(e)); if(p===1) break; }
    }
    if(!success) continue;
  }
  var seen={}, unique=[];
  for(var j=0;j<out.length;j++) if(!seen[out[j].id]) {seen[out[j].id]=true;unique.push(out[j]);}
  if(!unique.length && errors.length) throw new Error(errors.join(" | "));
  return unique.slice(offset,offset+limit);
}
function findRecord(id) {
  if(titleCache[id]) return titleCache[id];
  var pos=S(id).indexOf("|");
  if(pos<0) throw new Error("Unknown title");
  var site=S(id).substring(0,pos), url=S(id).substring(pos+1);
  var rows=pageCards(parse(url,site+"/"),site);
  if(rows.length) return rows[0];
  var r={id:id,url:url,site:site,title:url,category:"movie"};
  titleCache[id]=r; return r;
}
function toTitle(r) {
  return AnimeTitle({
    id:r.id, englishName:r.title, originalName:r.title,
    type:r.category==="series"?"tv":"movie", posterUrl:r.poster||null,
    pageUrl:r.url, description:r.description||null,
    year:null, episodeCount:null, genres:[]
  });
}
function resolve(raw, base) {
  raw=S(raw).trim().replace(/&amp;/g,"&").replace(/\\\//g,"/");
  if(!raw || /^(javascript:|data:|#)/i.test(raw)) return "";
  return S(Jsoup.resolve(base,raw));
}
function mediaLinks(url) {
  var doc=parse(url,url), body=bodyOf(doc), found=[], seen={};
  function add(raw, label, frame) {
    var u=resolve(raw,url);
    if(!/^https?:\/\//i.test(u) || seen[u]) return;
    var clean=u.toLowerCase().split("?")[0].split("#")[0];
    var ext=MEDIA_EXT.some(function(x){return clean.endsWith(x);});
    if(frame || ext) {
      seen[u]=true;
      found.push({url:u,label:label||"Original quality",embed:!!frame,referer:url});
    }
  }
  var nodes=body.select("video[src],video source[src],source[src],iframe[src],iframe[data-src],iframe[data-lazy-src],[data-hls],[data-file],[data-url],a[href]");
  for(var i=0;i<nodes.size();i++) {
    var el=nodes.get(i), tag=S(el.tagName()).toLowerCase();
    var raw=el.hasAttr("src")?S(el.attr("src")):
      el.hasAttr("data-src")?S(el.attr("data-src")):
      el.hasAttr("data-lazy-src")?S(el.attr("data-lazy-src")):
      el.hasAttr("data-hls")?S(el.attr("data-hls")):
      el.hasAttr("data-file")?S(el.attr("data-file")):
      el.hasAttr("data-url")?S(el.attr("data-url")):S(el.attr("href"));
    add(raw,S(el.text()).trim(),tag==="iframe");
  }
  var scripts=doc.select("script:not([src])");
  var pats=[
    /(?:file|src|source|hls|mp4)\s*[:=]\s*["'](https?:\/\/[^"'\s]+)["']/ig,
    /["'](https?:\/\/[^"'\s]+\.(?:m3u8|mpd|mp4|m4v|webm|mkv)(?:\?[^"']*)?)["']/ig
  ];
  for(var si=0;si<scripts.size();si++) {
    var st=S(scripts.get(si).data()).replace(/\\\//g,"/");
    for(var pi=0;pi<pats.length;pi++) {
      pats[pi].lastIndex=0; var m;
      while((m=pats[pi].exec(st))!==null) add(m[1],"Original quality",false);
    }
  }
  return found;
}
function groupsFor(record) {
  var episodeLinks=[];
  try {
    var doc=parse(record.url,record.site+"/"), body=bodyOf(doc);
    var anchors=body.select("a[href]");
    for(var i=0;i<anchors.size();i++) {
      var a=anchors.get(i), href=abs(a,"href"), label=S(a.text()).trim();
      if(!href || href===record.url || href.indexOf(record.site)!==0 || label.length<1) continue;
      if(/قسمت|اپیزود|episode|s\d{1,2}e\d{1,2}|فصل\s*\d+/i.test(label+" "+href)) {
        episodeLinks.push({url:href,label:label});
      }
    }
  } catch(e) {}
  var unique={}, eps=[];
  for(var j=0;j<episodeLinks.length;j++) if(!unique[episodeLinks[j].url]) {
    unique[episodeLinks[j].url]=true;
    var eid=record.id+"|ep|"+eps.length;
    episodeCache[eid]={url:episodeLinks[j].url,record:record};
    eps.push({id:eid,number:eps.length+1,title:episodeLinks[j].label});
  }
  if(!eps.length) {
    var eid2=record.id+"|ep|0";
    episodeCache[eid2]={url:record.url,record:record};
    eps.push({id:eid2,number:1,title:record.category==="series"?"Episode 1":"Full movie"});
  }
  return [{id:record.id+"|group",title:record.category==="series"?"Episodes":"Movie",episodes:eps}];
}
function linksFor(url, record) {
  var rows=mediaLinks(url), out=[];
  // The detail/episode page is the EMBED target. Hibiki's browser resolver opens it in
  // a child frame under the source site's origin and captures the real media requests
  // from nested player frames. Do not send a third-party iframe URL straight to <video>.
  out.push({
    url:url,
    type:"EMBED",
    quality:"Auto resolve",
    playerName:"Nana TV Browser",
    headers:{"Referer":record.site+"/","User-Agent":UA}
  });
  for(var i=0;i<rows.length;i++) {
    var r=rows[i];
    if(r.embed) continue;
    var clean=r.url.toLowerCase().split("?")[0].split("#")[0], type="";
    if(clean.endsWith(".m3u8")) type="DIRECT_HLS";
    else if(MEDIA_EXT.some(function(x){return x!==".mpd" && clean.endsWith(x);})) type="DIRECT_MP4";
    if(!type) continue;
    out.push({
      url:r.url,type:type,quality:r.label,
      playerName:"NANA direct stream",
      headers:{"Referer":r.referer,"User-Agent":UA}
    });
  }
  return out;
}
var Provider = {
  search:function(requestJson) {
    var req=JSON.parse(S(requestJson)), q=S(req.query).trim();
    var offset=Math.max(0,Number(req.offset||0)), limit=Math.min(60,Math.max(1,Number(req.limit||20)));
    var category=req.filters&&req.filters.type, c=S(category).toLowerCase();
    var rows=allRecords(q,0,Math.min(180,offset+limit));
    if(c==="movie"||c==="series") rows=rows.filter(function(r){return r.category===c;});
    return rows.slice(offset,offset+limit).map(toTitle);
  },
  latest:function(limit) {
    return allRecords("",0,Math.min(60,Math.max(1,Number(limit||20)))).map(toTitle);
  },
  getById:function(id) { return toTitle(findRecord(id)); },
  getSettings:function() {
    return {sortOptions:[{id:"latest",title:"Recently added"}],filters:[{id:"type",title:"Content type",type:"select",options:[{id:"movie",title:"Movies"},{id:"series",title:"TV Series"}]}]};
  },
  getPlaybackGroups:function(titleId) { return groupsFor(findRecord(titleId)); },
  getPlayerLinks:function(titleId,groupId,episodeId) {
    var r=findRecord(titleId), ep=episodeCache[S(episodeId)];
    if(!ep) { groupsFor(r); ep=episodeCache[S(episodeId)]; }
    if(!ep) throw new Error("Episode not found. Reopen the episode list.");
    var out=linksFor(ep.url, ep.record);
    if(!out.length) throw new Error("No playable stream was found on this page. The host may require its own resolver.");
    return out;
  }
};