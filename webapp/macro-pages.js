(function () {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
  const number = (value, digits = 2) => value == null || !Number.isFinite(Number(value)) ? "—" : Number(value).toLocaleString("zh-TW", { maximumFractionDigits:digits, minimumFractionDigits:digits });
  const turnover = value => {
    if(value==null||value==="")return "—";
    const amount=Number(value);
    if(!Number.isFinite(amount))return "—";
    return Math.abs(amount)>=1e12?`${number(amount/1e12,2)} 兆元`:`${number(amount/1e8,2)} 億元`;
  };
  const tone = value => Number(value) > 0 ? "up" : Number(value) < 0 ? "down" : "flat";
  let payload;

  async function loadData() {
    const response = await fetch("market_data.json", { cache:"no-cache" });
    if (!response.ok) throw new Error("市場資料暫時無法載入");
    payload = await response.json();
    document.querySelectorAll("[data-updated]").forEach(el => { el.textContent = `資料更新：${payload.updatedAt || "—"}`; });
    return payload;
  }

  function showError(error) {
    const target = $("pageError");
    if (target) { target.hidden = false; target.textContent = error.message || "資料載入失敗，請稍後再試。"; }
  }

  function lineChart(target, rows, valueKey = "close", label = "") {
    if (!target || !rows.length) { if (target) target.innerHTML = '<div class="chart-empty">目前沒有可顯示的歷史資料</div>'; return; }
    const W=920,H=310,L=62,R=18,T=18,B=36;
    const values=rows.map(row=>Number(row[valueKey])).filter(Number.isFinite);
    if (!values.length) { target.innerHTML='<div class="chart-empty">目前沒有可顯示的歷史資料</div>'; return; }
    let min=Math.min(...values),max=Math.max(...values); const pad=(max-min||Math.abs(max)||1)*.08; min-=pad;max+=pad;
    const x=i=>L+i*(W-L-R)/Math.max(1,rows.length-1), y=v=>T+(max-v)*(H-T-B)/(max-min);
    const path=rows.map((row,i)=>`${i?"L":"M"}${x(i).toFixed(1)},${y(Number(row[valueKey])).toFixed(1)}`).join(" ");
    const area=`${path} L${x(rows.length-1)},${H-B} L${x(0)},${H-B} Z`;
    const grid=[0,.25,.5,.75,1].map(p=>{const yy=T+p*(H-T-B),v=max-p*(max-min);return `<line class="chart-grid" x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}"/><text class="chart-label" x="${L-8}" y="${yy+4}" text-anchor="end">${number(v,Math.abs(v)<10?3:2)}</text>`}).join("");
    const dates=[0,Math.floor((rows.length-1)/2),rows.length-1].map(i=>`<text class="chart-label" x="${x(i)}" y="${H-9}" text-anchor="${i===0?"start":i===rows.length-1?"end":"middle"}">${esc(rows[i].date)}</text>`).join("");
    target.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}走勢圖"><defs><linearGradient id="marketArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".22"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>${grid}<path class="chart-area" d="${area}"/><path class="chart-line" d="${path}"/>${dates}</svg>`;
  }

  function periodWindow(rows, period) {
    const counts={"5D":5,"1M":22,"3M":66,"6M":132,"1Y":260};
    let start=Math.max(0,rows.length-(counts[period]||rows.length));
    if(period==="YTD"&&rows.length){const year=rows.at(-1).date.slice(0,4);start=Math.max(0,rows.findIndex(row=>row.date>=`${year}-01-01`));}
    return {start,end:rows.length};
  }

  function clampWindow(total,start,end,minimumSize=5) {
    const minimum=Math.min(minimumSize,total),span=Math.max(minimum,Math.min(total,Math.round(end-start)));
    let nextStart=Math.round(start),nextEnd=nextStart+span;
    if(nextStart<0){nextEnd-=nextStart;nextStart=0;}
    if(nextEnd>total){nextStart-=nextEnd-total;nextEnd=total;}
    return {start:Math.max(0,nextStart),end:Math.max(minimum,nextEnd)};
  }

  function interactiveIndexChart(target, allRows, view, label, chartType, volumeLabel, onViewChange) {
    const rows=allRows.slice(view.start,view.end);
    if(!rows.length){target.innerHTML='<div class="chart-empty">目前沒有可顯示的歷史資料</div>';return;}
    const narrow=target.clientWidth<600,W=narrow?Math.max(340,Math.round(target.clientWidth||360)):1000,H=narrow?300:390,L=narrow?10:18,R=narrow?58:76,T=20,B=narrow?34:38;
    const lows=rows.map(row=>Number(row.low??row.close)).filter(Number.isFinite),highs=rows.map(row=>Number(row.high??row.close)).filter(Number.isFinite);
    let min=Math.min(...lows),max=Math.max(...highs);const pad=(max-min||Math.abs(max)||1)*.07;min-=pad;max+=pad;
    const x=i=>L+i*(W-L-R)/Math.max(1,rows.length-1),y=value=>T+(max-value)*(H-T-B)/(max-min);
    const path=rows.map((row,index)=>`${index?"L":"M"}${x(index).toFixed(1)},${y(Number(row.close)).toFixed(1)}`).join(" ");
    const area=`${path} L${x(rows.length-1)},${H-B} L${x(0)},${H-B} Z`;
    const candles=rows.map((row,index)=>{const open=Number(row.open??row.close),close=Number(row.close),high=Number(row.high??row.close),low=Number(row.low??row.close),cx=x(index),width=Math.max(1.5,Math.min(9,(W-L-R)/Math.max(1,rows.length)*.62)),color=close>=open?"var(--up)":"var(--down)",bodyY=Math.min(y(open),y(close)),bodyH=Math.max(1.2,Math.abs(y(open)-y(close)));return `<line x1="${cx}" x2="${cx}" y1="${y(high)}" y2="${y(low)}" stroke="${color}" stroke-width="1.2" vector-effect="non-scaling-stroke"/><rect x="${cx-width/2}" y="${bodyY}" width="${width}" height="${bodyH}" rx=".6" fill="${color}"/>`;}).join("");
    const horizontal=[0,.2,.4,.6,.8,1].map(p=>{const yy=T+p*(H-T-B),value=max-p*(max-min);return `<line class="chart-grid" x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}"/><text class="chart-label" x="${W-R+7}" y="${yy+4}">${number(value,Math.abs(value)<10?3:2)}</text>`}).join("");
    const vertical=(narrow?[0,.5,1]:[0,.2,.4,.6,.8,1]).map(p=>{const index=Math.min(rows.length-1,Math.round(p*(rows.length-1))),xx=x(index);return `<line class="chart-grid" x1="${xx}" x2="${xx}" y1="${T}" y2="${H-B}"/><text class="chart-label" x="${xx}" y="${H-9}" text-anchor="${p===0?"start":p===1?"end":"middle"}">${esc(rows[index].date.slice(0,7))}</text>`}).join("");
    const last=allRows.at(-1),lastY=Number(last?.close)>=min&&Number(last?.close)<=max?y(Number(last.close)):null;
    const lastLine=lastY==null?"":`<line class="chart-last-line" x1="${L}" x2="${W-R}" y1="${lastY}" y2="${lastY}"/><text class="chart-last-label" x="${W-R+7}" y="${lastY+4}">${number(last.close,2)}</text>`;
    const priceGraphic=chartType==="candle"?candles:`<path fill="url(#indexArea)" d="${area}"/><path class="chart-line" d="${path}"/>`;
    target.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}${chartType==="candle"?" K 線圖":"收盤價線圖"}"><defs><linearGradient id="indexArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".34"/><stop offset="1" stop-color="var(--accent)" stop-opacity=".02"/></linearGradient></defs>${horizontal}${vertical}${priceGraphic}${lastLine}<g id="indexHover" visibility="hidden"><line id="indexCrossV" class="chart-crosshair" y1="${T}" y2="${H-B}"/><line id="indexCrossH" class="chart-crosshair" x1="${L}" x2="${W-R}"/><circle id="indexPoint" class="chart-point" r="4"/></g><rect id="indexHitArea" x="${L}" y="${T}" width="${W-L-R}" height="${H-T-B}" fill="transparent"/></svg><div class="chart-tooltip" hidden></div>`;
    const svg=target.querySelector("svg"),hit=target.querySelector("#indexHitArea"),hover=target.querySelector("#indexHover"),vLine=target.querySelector("#indexCrossV"),hLine=target.querySelector("#indexCrossH"),point=target.querySelector("#indexPoint"),tip=target.querySelector(".chart-tooltip");
    const coords=event=>{const rect=svg.getBoundingClientRect();return {x:(event.clientX-rect.left)*W/rect.width,y:(event.clientY-rect.top)*H/rect.height,rect};};
    let drag=null;
    hit.addEventListener("pointermove",event=>{
      const pos=coords(event),ratio=Math.max(0,Math.min(1,(pos.x-L)/(W-L-R))),index=Math.min(rows.length-1,Math.round(ratio*(rows.length-1))),row=rows[index],cx=x(index),cy=y(Number(row.close)),hy=Math.max(T,Math.min(H-B,pos.y));
      hover.setAttribute("visibility","visible");vLine.setAttribute("x1",cx);vLine.setAttribute("x2",cx);hLine.setAttribute("y1",hy);hLine.setAttribute("y2",hy);point.setAttribute("cx",cx);point.setAttribute("cy",cy);
      const hasTurnover=Boolean(volumeLabel),metricLabel=volumeLabel||"成交量",metricValue=hasTurnover?turnover(row.turnover):(row.volume==null?"—":Number(row.volume).toLocaleString("en-US")),metricRow=volumeLabel===null?"":`<div class="chart-tooltip-row"><span>${esc(metricLabel)}</span><span>${metricValue}</span></div>`;
      tip.hidden=false;tip.classList.toggle("left",ratio>.68);tip.style.left=`${cx/W*pos.rect.width}px`;tip.style.top=`${cy/H*pos.rect.height}px`;tip.innerHTML=`<strong>${esc(row.date)}</strong>${[["收盤",row.close],["開盤",row.open??row.close],["最高",row.high??row.close],["最低",row.low??row.close]].map(([key,value])=>`<div class="chart-tooltip-row"><span>${key}</span><span>${number(value,2)}</span></div>`).join("")}${metricRow}`;
    });
    hit.addEventListener("pointerleave",()=>{if(!drag){hover.setAttribute("visibility","hidden");tip.hidden=true;}});
    hit.addEventListener("pointerdown",event=>{drag={clientX:event.clientX,start:view.start,end:view.end};hit.setPointerCapture?.(event.pointerId);});
    hit.addEventListener("pointerup",event=>{if(!drag)return;const rect=svg.getBoundingClientRect(),span=drag.end-drag.start,shift=Math.round(-(event.clientX-drag.clientX)/Math.max(1,rect.width)*span);if(Math.abs(event.clientX-drag.clientX)>4)onViewChange(clampWindow(allRows.length,drag.start+shift,drag.end+shift));drag=null;});
    hit.addEventListener("pointercancel",()=>{drag=null;});
    hit.addEventListener("wheel",event=>{event.preventDefault();const pos=coords(event),anchor=Math.max(0,Math.min(1,(pos.x-L)/(W-L-R))),span=view.end-view.start,nextSpan=Math.max(5,Math.min(allRows.length,Math.round(span*(event.deltaY>0?1.22:.82)))),anchorIndex=view.start+span*anchor;onViewChange(clampWindow(allRows.length,anchorIndex-nextSpan*anchor,anchorIndex+nextSpan*(1-anchor)));},{passive:false});
  }

  function interactiveLineChart(target, allRows, view, label, options, onViewChange) {
    const rows=allRows.slice(view.start,view.end),minimum=options.minimum??3;
    if(!rows.length){target.innerHTML='<div class="chart-empty">目前沒有可顯示的歷史資料</div>';return;}
    const narrow=target.clientWidth<600,W=narrow?Math.max(340,Math.round(target.clientWidth||360)):1000,H=narrow?300:390,L=narrow?12:20,R=narrow?58:76,T=20,B=narrow?38:42;
    const values=rows.map(row=>Number(row.close)).filter(Number.isFinite);
    let min=Math.min(...values),max=Math.max(...values);
    if(options.zeroBaseline){const extent=Math.max(Math.abs(min),Math.abs(max))||1;min=-extent*1.1;max=extent*1.1;}
    else{const pad=(max-min||Math.abs(max)||1)*.08;min-=pad;max+=pad;}
    const x=i=>L+i*(W-L-R)/Math.max(1,rows.length-1),y=value=>T+(max-value)*(H-T-B)/(max-min);
    const path=rows.map((row,index)=>`${index?"L":"M"}${x(index).toFixed(1)},${y(Number(row.close)).toFixed(1)}`).join(" "),area=`${path} L${x(rows.length-1)},${H-B} L${x(0)},${H-B} Z`;
    const flowSegments=options.zeroBaseline?rows.slice(1).map((row,index)=>{
      const previous=rows[index],a=Number(previous.close),b=Number(row.close),x1=x(index),x2=x(index+1),y1=y(a),y2=y(b),sign=value=>value<0?"negative":"positive";
      if(a*b<0){const ratio=-a/(b-a),crossX=x1+(x2-x1)*ratio,zeroY=y(0);return `<path class="series-${sign(a)}" d="M${x1},${y1} L${crossX},${zeroY}"/><path class="series-${sign(b)}" d="M${crossX},${zeroY} L${x2},${y2}"/>`;}
      return `<path class="series-${sign((a+b)/2)}" d="M${x1},${y1} L${x2},${y2}"/>`;
    }).join("")+rows.map((row,index)=>`<circle class="series-${Number(row.close)<0?"negative":Number(row.close)>0?"positive":"neutral"}" cx="${x(index)}" cy="${y(Number(row.close))}" r="2.4"/>`).join(""):"";
    const zeroLine=options.zeroBaseline?`<line class="chart-zero-line" x1="${L}" x2="${W-R}" y1="${y(0)}" y2="${y(0)}"/><text class="chart-zero-label" x="${L+5}" y="${y(0)-6}">0・買賣平衡</text>`:"";
    const horizontal=[0,.2,.4,.6,.8,1].map(p=>{const yy=T+p*(H-T-B),value=max-p*(max-min);return `<line class="chart-grid" x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}"/><text class="chart-label" x="${W-R+7}" y="${yy+4}">${number(value,options.digits??3)}${esc(options.ySuffix||"")}</text>`}).join("");
    const tickRatios=rows.length<=6?rows.map((_,index)=>rows.length===1?0:index/(rows.length-1)):(narrow?[0,.5,1]:[0,.2,.4,.6,.8,1]);
    const vertical=tickRatios.map(p=>{const index=Math.min(rows.length-1,Math.round(p*(rows.length-1))),xx=x(index),text=options.xLabel?options.xLabel(rows[index]):rows[index].date;return `<line class="chart-grid" x1="${xx}" x2="${xx}" y1="${T}" y2="${H-B}"/><text class="chart-label" x="${xx}" y="${H-10}" text-anchor="${p===0?"start":p===1?"end":"middle"}">${esc(text)}</text>`}).join("");
    target.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><defs><linearGradient id="seriesArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".3"/><stop offset="1" stop-color="var(--accent)" stop-opacity=".02"/></linearGradient></defs>${horizontal}${vertical}${options.zeroBaseline?flowSegments:`<path fill="url(#seriesArea)" d="${area}"/><path class="chart-line" d="${path}"/>`}${zeroLine}<g id="seriesHover" visibility="hidden"><line id="seriesCrossV" class="chart-crosshair" y1="${T}" y2="${H-B}"/><line id="seriesCrossH" class="chart-crosshair" x1="${L}" x2="${W-R}"/><circle id="seriesPoint" class="chart-point" r="4"/></g><rect id="seriesHitArea" x="${L}" y="${T}" width="${W-L-R}" height="${H-T-B}" fill="transparent"/></svg><div class="chart-tooltip" hidden></div>`;
    const svg=target.querySelector("svg"),hit=target.querySelector("#seriesHitArea"),hover=target.querySelector("#seriesHover"),vLine=target.querySelector("#seriesCrossV"),hLine=target.querySelector("#seriesCrossH"),point=target.querySelector("#seriesPoint"),tip=target.querySelector(".chart-tooltip");
    const coords=event=>{const rect=svg.getBoundingClientRect();return{x:(event.clientX-rect.left)*W/rect.width,y:(event.clientY-rect.top)*H/rect.height,rect};};let drag=null;
    hit.addEventListener("pointermove",event=>{const pos=coords(event),ratio=Math.max(0,Math.min(1,(pos.x-L)/(W-L-R))),index=Math.min(rows.length-1,Math.round(ratio*(rows.length-1))),row=rows[index],cx=x(index),cy=y(Number(row.close)),hy=Math.max(T,Math.min(H-B,pos.y)),rowLabel=options.tooltipLabel?options.tooltipLabel(row):row.date;hover.setAttribute("visibility","visible");vLine.setAttribute("x1",cx);vLine.setAttribute("x2",cx);hLine.setAttribute("y1",hy);hLine.setAttribute("y2",hy);point.setAttribute("cx",cx);point.setAttribute("cy",cy);tip.hidden=false;tip.classList.toggle("left",ratio>.68);tip.style.left=`${cx/W*pos.rect.width}px`;tip.style.top=`${cy/H*pos.rect.height}px`;const state=options.zeroBaseline?(row.close>0?"・買超":row.close<0?"・賣超":"・平衡"):"",sign=options.zeroBaseline&&row.close>0?"+":"";tip.innerHTML=`<strong>${esc(rowLabel)}</strong><div class="chart-tooltip-row"><span>${esc(options.valueLabel||"數值")}</span><span>${sign}${number(row.close,options.digits??3)}${esc(options.ySuffix||"")}${state}</span></div>`;});
    hit.addEventListener("pointerleave",()=>{if(!drag){hover.setAttribute("visibility","hidden");tip.hidden=true;}});
    hit.addEventListener("pointerdown",event=>{drag={clientX:event.clientX,start:view.start,end:view.end};hit.setPointerCapture?.(event.pointerId);});
    hit.addEventListener("pointerup",event=>{if(!drag)return;const rect=svg.getBoundingClientRect(),span=drag.end-drag.start,shift=Math.round(-(event.clientX-drag.clientX)/Math.max(1,rect.width)*span);if(Math.abs(event.clientX-drag.clientX)>4)onViewChange(clampWindow(allRows.length,drag.start+shift,drag.end+shift,minimum));drag=null;});
    hit.addEventListener("pointercancel",()=>{drag=null;});
    hit.addEventListener("wheel",event=>{event.preventDefault();const pos=coords(event),anchor=Math.max(0,Math.min(1,(pos.x-L)/(W-L-R))),span=view.end-view.start,nextSpan=Math.max(minimum,Math.min(allRows.length,Math.round(span*(event.deltaY>0?1.22:.82)))),anchorIndex=view.start+span*anchor;onViewChange(clampWindow(allRows.length,anchorIndex-nextSpan*anchor,anchorIndex+nextSpan*(1-anchor),minimum));},{passive:false});
  }

  function bindExpandedPanel(panel,button,onChange) {
    button.addEventListener("click",()=>{const expanded=panel.classList.toggle("chart-expanded");document.body.style.overflow=expanded?"hidden":"";button.setAttribute("aria-pressed",String(expanded));onChange?.();});
    document.addEventListener("keydown",event=>{if(event.key==="Escape"&&panel.classList.contains("chart-expanded")){panel.classList.remove("chart-expanded");document.body.style.overflow="";button.setAttribute("aria-pressed","false");onChange?.();}});
  }

  function initMarketMargin(data) {
    initMarketCreditRisk(data);
    const margin=data.marketMargin||{},rows=(margin.rows||[]).filter(row=>row.marginBalanceThousandTwd!=null&&row.shortBalanceLots!=null).sort((a,b)=>a.date.localeCompare(b.date));
    const summary=$("marketMarginSummary"),chart=$("marketMarginChart"),table=$("marketMarginTable"),date=$("marketMarginDate");
    if(!rows.length){date.textContent="目前沒有上市大盤資券資料";summary.innerHTML="";chart.innerHTML='<div class="chart-empty">證交所資料尚未取得</div>';table.innerHTML="";return;}
    const latest=rows.at(-1),amount=value=>number(value/100000,2),signed=(value,convert)=>`${value>0?"+":""}${convert(value)}`;
    const change=(value,convert)=>`<b class="${tone(value)}">${signed(value,convert)}</b>`;
    date.textContent=`證交所信用交易統計・資料日 ${margin.asOf||latest.date}`;
    summary.innerHTML=`<div class="market-margin-card"><span>融資金額餘額</span><strong>${amount(latest.marginBalanceThousandTwd)} 億元</strong><small>當日增減 ${change(latest.marginDeltaThousandTwd,amount)} 億元</small></div>`+
      `<div class="market-margin-card"><span>融資張數餘額</span><strong>${number(latest.marginBalanceLots,0)} 張</strong><small>當日增減 ${change(latest.marginDeltaLots,value=>number(value,0))} 張</small></div>`+
      `<div class="market-margin-card"><span>融券張數餘額</span><strong>${number(latest.shortBalanceLots,0)} 張</strong><small>當日增減 ${change(latest.shortDeltaLots,value=>number(value,0))} 張</small></div>`+
      `<div class="market-margin-card market-maintenance-card"><span>上市大盤融資維持率（估算）</span><strong>${latest.maintenanceRatioEstimate==null?"—":`${number(latest.maintenanceRatioEstimate,2)}%`}</strong><small>${latest.maintenanceCoveragePct==null?"尚無可用估算資料":`收盤價涵蓋 ${number(latest.maintenanceCoveragePct,1)}% 融資餘額`}</small></div>`;
    table.innerHTML='<table><thead><tr><th>交易日</th><th>融資金額（億元）</th><th>當日增減（億元）</th><th>融券餘額（張）</th><th>當日增減（張）</th><th>融資維持率估算</th></tr></thead><tbody>'+
      rows.slice(-10).reverse().map(row=>`<tr><td>${esc(row.date)}</td><td>${amount(row.marginBalanceThousandTwd)}</td><td class="${tone(row.marginDeltaThousandTwd)}">${signed(row.marginDeltaThousandTwd,amount)}</td><td>${number(row.shortBalanceLots,0)}</td><td class="${tone(row.shortDeltaLots)}">${signed(row.shortDeltaLots,value=>number(value,0))}</td><td>${row.maintenanceRatioEstimate==null?"—":`${number(row.maintenanceRatioEstimate,2)}%`}</td></tr>`).join("")+'</tbody></table>';
    let metric="amount",days=20,chartView=null;
    function renderChart(){
      document.querySelectorAll("[data-margin-metric]").forEach(button=>button.classList.toggle("active",button.dataset.marginMetric===metric));
      document.querySelectorAll("[data-margin-days]").forEach(button=>button.classList.toggle("active",Number(button.dataset.marginDays)===days));
      const shown=rows.slice(-days),isAmount=metric==="amount",series=shown.map(row=>({date:row.date,close:isAmount?row.marginBalanceThousandTwd/100000:row.shortBalanceLots}));
      const label=isAmount?"上市大盤融資金額餘額":"上市大盤融券張數餘額",unit=isAmount?" 億元":" 張",view=chartView||{start:0,end:series.length};
      interactiveLineChart(chart,series,view,label,{digits:isAmount?2:0,ySuffix:unit,valueLabel:label},next=>{chartView=next;renderChart();});
    }
    $("marketMarginPanel").addEventListener("click",event=>{const metricButton=event.target.closest("[data-margin-metric]"),daysButton=event.target.closest("[data-margin-days]");if(metricButton){metric=metricButton.dataset.marginMetric;chartView=null;renderChart();}if(daysButton){days=Number(daysButton.dataset.marginDays);chartView=null;renderChart();}});
    renderChart();
  }

  function initMarketCreditRisk(data) {
    const rows=(data.marketCreditRisk?.rows||[]).slice().sort((a,b)=>a.date.localeCompare(b.date));
    const latest=rows.at(-1),previous=rows.at(-2),summary=$("marketCreditSummary"),date=$("marketCreditDate");
    const ratio=latest?.maintenanceRatio,accounts=latest?.marginCallAccounts;
    date.textContent=latest?`證交所官方統計・資料日 ${latest.date}${data.marketMargin?.asOf&&data.marketMargin.asOf!==latest.date?`（上市資券資料日 ${data.marketMargin.asOf}，公布時間不同）`:""}`:"證交所官方資料尚未取得";
    const delta=(value,prior,digits,unit)=>value==null||prior==null?"尚無前一資料日可比較":`較前一資料日 ${value-prior>0?"+":""}${number(value-prior,digits)} ${unit}`;
    summary.innerHTML=`<div class="market-margin-card market-maintenance-card"><span>整戶維持率（全市場官方）</span><strong>${ratio==null?"—":`${number(ratio,2)}%`}</strong><small>${delta(ratio,previous?.maintenanceRatio,2,"個百分點")}</small><small>證交所名稱：全市場擔保維持率</small></div>`+
      `<div class="market-margin-card"><span>追繳戶數（全市場官方）</span><strong>${accounts==null?"—":`${number(accounts,0)} 戶`}</strong><small>${delta(accounts,previous?.marginCallAccounts,0,"戶")}</small><small>截至資料日低於追繳門檻之戶數</small></div>`;
  }

  function initMarketInstitutional(data) {
    const block=data.marketInstitutional||{},rows=(block.rows||[]).slice().sort((a,b)=>a.date.localeCompare(b.date));
    const summary=$("marketInstitutionalSummary"),chart=$("marketInstitutionalChart"),table=$("marketInstitutionalTable"),date=$("marketInstitutionalDate");
    if(!rows.length){date.textContent="目前沒有上市大盤三大法人資料";summary.innerHTML="";chart.innerHTML='<div class="chart-empty">證交所法人資料尚未取得</div>';table.innerHTML="";return;}
    const amount=value=>number(value/100000000,2),signed=value=>`${value>0?"+":""}${amount(value)}`,latest=rows.at(-1);
    const investors=[{key:"foreign",label:"外資（不含外資自營商）"},{key:"trust",label:"投信"},{key:"dealer",label:"自營商"}];
    date.textContent=`證交所三大法人買賣金額統計表・資料日 ${block.asOf||latest.date}`;
    summary.innerHTML=investors.map(item=>{const buy=latest[`${item.key}BuyTwd`],sell=latest[`${item.key}SellTwd`],net=latest[`${item.key}NetTwd`];return `<div class="market-margin-card"><span>${item.label}・買進／賣出</span><strong>${amount(buy)}／${amount(sell)} 億</strong><small>買賣超 <b class="${tone(net)}">${signed(net)} 億元</b></small></div>`;}).join("")+`<div class="market-margin-card"><span>三大法人合計買賣超</span><strong class="${tone(latest.totalNetTwd)}">${signed(latest.totalNetTwd)} 億元</strong><small>${latest.date}・買進 ${amount(latest.totalBuyTwd)} 億／賣出 ${amount(latest.totalSellTwd)} 億</small></div>`;
    const cols=[...investors.map(item=>[item.label,`${item.key}NetTwd`]),["三大法人合計","totalNetTwd"]];
    table.innerHTML='<table><thead><tr><th>交易日</th>'+cols.map(([label])=>`<th>${esc(label)}淨額（億元）</th>`).join("")+'</tr></thead><tbody>'+rows.slice(-10).reverse().map(row=>`<tr><td>${esc(row.date)}</td>${cols.map(([,key])=>`<td class="${tone(row[key])}">${signed(row[key])}</td>`).join("")}</tr>`).join("")+'</tbody></table>';
    const metrics={foreign:{key:"foreignNetTwd",label:"外資買賣超"},trust:{key:"trustNetTwd",label:"投信買賣超"},dealer:{key:"dealerNetTwd",label:"自營商買賣超"},total:{key:"totalNetTwd",label:"三大法人合計買賣超"}};
    let metric="foreign",days=20,chartView=null;
    function renderChart(){
      document.querySelectorAll("[data-institutional-metric]").forEach(button=>button.classList.toggle("active",button.dataset.institutionalMetric===metric));
      document.querySelectorAll("[data-institutional-days]").forEach(button=>button.classList.toggle("active",Number(button.dataset.institutionalDays)===days));
      const selectedMetric=metrics[metric],shown=rows.slice(-days),series=shown.map(row=>({date:row.date,close:row[selectedMetric.key]/100000000})),view=chartView||{start:0,end:series.length};
      interactiveLineChart(chart,series,view,`${selectedMetric.label}走勢`,{digits:2,ySuffix:" 億元",valueLabel:`${selectedMetric.label}（億元）`,zeroBaseline:true},next=>{chartView=next;renderChart();});
    }
    $("marketInstitutionalPanel").addEventListener("click",event=>{const metricButton=event.target.closest("[data-institutional-metric]"),daysButton=event.target.closest("[data-institutional-days]");if(metricButton){metric=metricButton.dataset.institutionalMetric;chartView=null;renderChart();}if(daysButton){days=Number(daysButton.dataset.institutionalDays);chartView=null;renderChart();}});
    renderChart();
  }


  function initIndices(data) {
    const cards=$("indexCards"),chart=$("indexChart"),title=$("chartTitle"),meta=$("chartMeta"),latest=$("indexLatest"),move=$("indexMove"),volume=$("indexVolume"),weekRange=$("indexWeekRange"),asOf=$("quoteAsOf"),panel=$("indexChartPanel");
    initMarketMargin(data);
    initMarketInstitutional(data);
    let selected=data.indices[0],period="1Y",chartType="line",view=periodWindow(selected.rows,period);
    const groupFor=item=>item.region==="商品"?"commodities":item.region.startsWith("美國")?"us":"asia",groups=[{id:"asia",title:"亞洲市場",description:"台灣、日本與韓國主要股價指數"},{id:"us",title:"美股指數",description:"大型股、科技、半導體、小型股與市場波動"},{id:"commodities",title:"商品市場",description:"國際原油價格參考"}];
    function renderCards(){cards.innerHTML=groups.map(group=>{const rows=data.indices.filter(item=>groupFor(item)===group.id);return `<div class="index-group"><div class="index-group-head"><div><span>${esc(group.title)}</span><small>${esc(group.description)}</small></div><b>${rows.length} 項</b></div><div class="index-group-grid">${rows.map(item=>`<button class="market-card${item.id===selected.id?" active":""}" data-index-id="${esc(item.id)}"><span class="region">${esc(item.region)}</span><h2>${esc(item.name)}</h2><div class="quote">${number(item.latest,item.decimals ?? 2)}</div><div class="change ${tone(item.change)}">${Number(item.change)>0?"+":""}${number(item.change,item.decimals ?? 2)} ・ ${Number(item.changePct)>0?"+":""}${number(item.changePct,2)}%</div><small class="quote-basis">${esc(item.quoteLabel||"最近收盤")}・${esc(item.asOf)}${item.quoteTime?` ${esc(item.quoteTime)}`:""}</small></button>`).join("")}</div></div>`;}).join("")}
    renderCards();
    function renderChart(){interactiveIndexChart(chart,selected.rows,view,selected.name,chartType,selected.turnoverLabel||selected.volumeLabel||"",next=>{view=next;renderChart();});}
    function render() {
      $("marketMarginPanel").hidden=selected.id!=="twii";
      $("marketInstitutionalPanel").hidden=selected.id!=="twii";
      cards.querySelectorAll("button").forEach(btn=>btn.classList.toggle("active",btn.dataset.indexId===selected.id));
      document.querySelectorAll("[data-period]").forEach(btn=>btn.classList.toggle("active",btn.dataset.period===period));
      title.textContent=selected.name;meta.textContent=`${selected.symbol}・${selected.currency||""}・${selected.source}`;asOf.textContent=`${selected.quoteLabel||"最近收盤"}｜${selected.asOf}`;latest.textContent=number(selected.latest,selected.decimals??2);
      move.className=tone(selected.change);move.textContent=`${selected.change>0?"▲ +":selected.change<0?"▼ ":""}${number(selected.change,selected.decimals??2)} (${selected.changePct>0?"+":""}${number(selected.changePct,2)}%)`;
      const lastRow=selected.rows.at(-1),lows=selected.rows.slice(-260).map(row=>Number(row.low??row.close)).filter(Number.isFinite),highs=selected.rows.slice(-260).map(row=>Number(row.high??row.close)).filter(Number.isFinite);
      document.querySelectorAll("[data-index-chart-type]").forEach(btn=>btn.classList.toggle("active",btn.dataset.indexChartType===chartType));
      volume.previousElementSibling.textContent=selected.turnoverLabel||selected.volumeLabel||"成交量";
      volume.textContent=selected.turnoverLabel?turnover(lastRow?.turnover):(lastRow?.volume==null?"—":Number(lastRow.volume).toLocaleString("en-US"));weekRange.textContent=`${number(selected.week52Low??Math.min(...lows),2)} – ${number(selected.week52High??Math.max(...highs),2)}`;
      renderChart();
    }
    function zoom(factor){const span=view.end-view.start,nextSpan=Math.max(5,Math.min(selected.rows.length,Math.round(span*factor))),center=(view.start+view.end)/2;view=clampWindow(selected.rows.length,center-nextSpan/2,center+nextSpan/2);renderChart();}
    cards.addEventListener("click",event=>{const button=event.target.closest("[data-index-id]");if(!button)return;selected=data.indices.find(item=>item.id===button.dataset.indexId);period="1Y";view=periodWindow(selected.rows,period);render();requestAnimationFrame(()=>panel.scrollIntoView({behavior:"smooth",block:"start"}));});
    document.querySelector(".range-switch")?.addEventListener("click",event=>{const button=event.target.closest("[data-period]");if(!button)return;period=button.dataset.period;view=periodWindow(selected.rows,period);render();});
    document.querySelector(".index-chart-type")?.addEventListener("click",event=>{const button=event.target.closest("[data-index-chart-type]");if(!button)return;chartType=button.dataset.indexChartType;render();});
    $("zoomIn").addEventListener("click",()=>zoom(.75));$("zoomOut").addEventListener("click",()=>zoom(1.3));$("resetZoom").addEventListener("click",()=>{view=periodWindow(selected.rows,period);renderChart();});
    $("fullscreenChart").addEventListener("click",()=>{const expanded=panel.classList.toggle("chart-expanded");document.body.style.overflow=expanded?"hidden":"";$("fullscreenChart").setAttribute("aria-pressed",String(expanded));});
    document.addEventListener("keydown",event=>{if(event.key==="Escape"){panel.classList.remove("chart-expanded");document.body.style.overflow="";$("fullscreenChart").setAttribute("aria-pressed","false");}});
    let liveLoading=false;
    async function refreshTaiex(){if(liveLoading||document.hidden)return;liveLoading=true;try{const response=await fetch("/api/taiwan_index",{cache:"no-store"}),quote=await response.json();if(!response.ok||!quote.ok)return;const item=data.indices.find(entry=>entry.id==="twii");if(!item)return;item.latest=quote.latest;item.change=quote.change;item.changePct=quote.changePct;item.asOf=quote.date;item.quoteTime=quote.time;item.quoteLabel=quote.quoteLabel;item.source=quote.source;const row={date:quote.date,open:quote.open,high:quote.high,low:quote.low,close:quote.latest,turnover:null},oldLength=item.rows.length,wasAtEnd=view.end===oldLength,last=item.rows.at(-1);if(last?.date===quote.date)item.rows[item.rows.length-1]={...last,...row};else item.rows.push(row);if(selected.id==="twii"&&wasAtEnd&&item.rows.length>oldLength)view={start:view.start+1,end:view.end+1};renderCards();if(selected.id==="twii"){selected=item;render();}}catch(_){}finally{liveLoading=false}}
    refreshTaiex();const liveTimer=setInterval(refreshTaiex,30000);window.addEventListener("pagehide",()=>clearInterval(liveTimer),{once:true});document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshTaiex()});
    render();
  }

  function currencyByCode(data, code) { return data.currencies.find(item=>item.code===code); }
  function crossRows(from,to) {
    if (from.code === "USD") return (to.rows || []).map(row => ({ date:row.date, close:1 / row.usdPerUnit })).filter(row => Number.isFinite(row.close));
    if (to.code === "USD") return (from.rows || []).map(row => ({ date:row.date, close:row.usdPerUnit })).filter(row => Number.isFinite(row.close));
    const a=new Map((from.rows||[]).map(row=>[row.date,row.usdPerUnit])),b=new Map((to.rows||[]).map(row=>[row.date,row.usdPerUnit]));
    return [...a.keys()].filter(date=>b.has(date)).sort().map(date=>({date,close:a.get(date)/b.get(date)})).filter(row=>Number.isFinite(row.close));
  }
  function initDollarIndex(data) {
    const item=data.dollarIndex,panel=$("dxyChartPanel"),chart=$("dxyChart");
    if(!item||!item.rows?.length){if(panel)panel.hidden=true;return;}
    const latest=item.rows.at(-1),previous=item.rows.at(-2),change=latest.close-(previous?.close??latest.close),changePct=previous?.close?change/previous.close*100:0,lows=item.rows.slice(-260).map(row=>Number(row.low??row.close)).filter(Number.isFinite),highs=item.rows.slice(-260).map(row=>Number(row.high??row.close)).filter(Number.isFinite);
    $("dxyAsOf").textContent=`美元指數每日參考行情｜${item.asOf}`;$("dxyLatest").textContent=number(item.latest,2);$("dxyMove").className=tone(change);$("dxyMove").textContent=`${change>0?"▲ +":change<0?"▼ ":""}${number(change,2)} (${changePct>0?"+":""}${number(changePct,2)}%)`;$("dxyMeta").textContent=`${item.symbol}・${item.source}`;
    $("dxyFacts").innerHTML=[["開盤",latest.open],["最高",latest.high],["昨收",previous?.close],["最低",latest.low],["52 週區間",`${number(item.week52Low??Math.min(...lows),2)} – ${number(item.week52High??Math.max(...highs),2)}`]].map(([label,value],index)=>`<div class="dxy-fact${index===4?" wide":""}"><span>${label}</span><strong>${typeof value==="number"?number(value,2):esc(value)}</strong></div>`).join("");
    const tech=window.TechnicalChartCore.create(chart,{label:"美元指數技術分析",chartType:"candle",mas:[5,10,20],indicators:["kd"],defaultRange:60,onStateChange:updateControls});
    function updateControls(){const state=tech.state();document.querySelectorAll("[data-dxy-chart-type]").forEach(btn=>btn.classList.toggle("active",btn.dataset.dxyChartType===state.chartType));document.querySelectorAll("[data-dxy-ma]").forEach(btn=>btn.classList.toggle("active",state.mas.includes(Number(btn.dataset.dxyMa))));document.querySelectorAll("[data-dxy-indicator]").forEach(btn=>btn.classList.toggle("active",state.indicators.includes(btn.dataset.dxyIndicator)));document.querySelectorAll("[data-dxy-days]").forEach(btn=>{const days=btn.dataset.dxyDays==="all"?item.rows.length:Number(btn.dataset.dxyDays);btn.classList.toggle("active",state.span===Math.min(days,item.rows.length));});const first=item.rows[tech.view.start],last=item.rows[tech.view.end-1];$("dxyVisibleRange").textContent=first&&last?`${first.date} ～ ${last.date}・${state.span} 日`:"";}
    $("dxyChartTypes").addEventListener("click",event=>{const button=event.target.closest("[data-dxy-chart-type]");if(button)tech.setChartType(button.dataset.dxyChartType);});$("dxyMaLegend").addEventListener("click",event=>{const button=event.target.closest("[data-dxy-ma]");if(button)tech.toggleMa(Number(button.dataset.dxyMa));});$("dxyIndicators").addEventListener("click",event=>{const button=event.target.closest("[data-dxy-indicator]");if(button)tech.toggleIndicator(button.dataset.dxyIndicator);});$("dxyPeriods").addEventListener("click",event=>{const button=event.target.closest("[data-dxy-days]");if(button)tech.setRange(button.dataset.dxyDays==="all"?"all":Number(button.dataset.dxyDays));});$("dxyZoomIn").addEventListener("click",()=>tech.zoom(.75));$("dxyZoomOut").addEventListener("click",()=>tech.zoom(1.3));$("dxyResetZoom").addEventListener("click",()=>tech.reset());bindExpandedPanel(panel,$("dxyFullscreen"),()=>tech.render());tech.setRows(item.rows);
  }
  function initForex(data) {
    initDollarIndex(data);
    initCurrencyIndices(data);
    const from=$("fromCurrency"),to=$("toCurrency"),amount=$("fxAmount"),result=$("conversionResult"),formula=$("conversionFormula"),chartTitle=$("fxChartTitle"),chart=$("fxChart"),panel=$("fxChartPanel");
    const options=data.currencies.map(item=>`<option value="${item.code}">${item.code}・${esc(item.name)}</option>`).join("");from.innerHTML=options;to.innerHTML=options;from.value="USD";to.value="TWD";
    let period="1Y",series=[],view={start:0,end:0};
    function renderChart(){const source=currencyByCode(data,from.value),target=currencyByCode(data,to.value);interactiveLineChart(chart,series,view,`${source.code}兌${target.code}匯率走勢`,{digits:Math.max(source.code==="JPY"||target.code==="JPY"?2:4,2),valueLabel:`1 ${source.code} 可兌 ${target.code}`},next=>{view=next;renderChart();});}
    function render(resetView=false){const source=currencyByCode(data,from.value),target=currencyByCode(data,to.value),value=Math.max(0,Number(amount.value)||0),rate=source.usdPerUnit/target.usdPerUnit,converted=value*rate;result.textContent=`${number(converted,4)} ${target.code}`;formula.textContent=`${number(value,2)} ${source.code} × ${number(rate,6)} = ${number(converted,4)} ${target.code}`;series=crossRows(source,target).slice(-260);if(resetView||view.end>series.length||!view.end)view=periodWindow(series,period);chartTitle.textContent=`${source.code} / ${target.code} 匯率走勢`;document.querySelectorAll("#fxPeriods [data-period]").forEach(btn=>btn.classList.toggle("active",btn.dataset.period===period));renderChart();}
    function zoom(factor){const span=view.end-view.start,nextSpan=Math.max(5,Math.min(series.length,Math.round(span*factor))),center=(view.start+view.end)/2;view=clampWindow(series.length,center-nextSpan/2,center+nextSpan/2);renderChart();}
    [from,to].forEach(el=>el.addEventListener("change",()=>{period="1Y";render(true);}));amount.addEventListener("input",()=>render(false));
    $("swapCurrency").addEventListener("click",()=>{const value=from.value;from.value=to.value;to.value=value;period="1Y";render(true);});
    $("fxPeriods").addEventListener("click",event=>{const button=event.target.closest("[data-period]");if(!button)return;period=button.dataset.period;view=periodWindow(series,period);render();});
    $("fxZoomIn").addEventListener("click",()=>zoom(.75));$("fxZoomOut").addEventListener("click",()=>zoom(1.3));$("fxResetZoom").addEventListener("click",()=>{view=periodWindow(series,period);renderChart();});bindExpandedPanel(panel,$("fxFullscreen"),renderChart);
    $("fxTableBody").innerHTML=data.currencies.filter(item=>item.code!=="TWD").map(item=>{const twd=currencyByCode(data,"TWD"),rate=item.usdPerUnit/twd.usdPerUnit;return `<tr><td>${item.code}・${esc(item.name)}</td><td>${number(rate,4)}</td><td>${esc(item.asOf)}</td></tr>`}).join("");render(true);
  }

  function initCurrencyIndices(data) {
    const cards=$("currencyIndexCards"),chart=$("currencyIndexChart"),items=data.currencyIndices||[];
    if(!cards||!chart||!items.length){if(cards)cards.innerHTML='<div class="chart-empty">目前沒有可顯示的貨幣指數</div>';return;}
    let selected=items[0],period="1Y",series=selected.rows.slice(),view=periodWindow(series,period);
    cards.innerHTML=items.map(item=>`<button class="currency-index-card${item.id===selected.id?" active":""}" data-currency-index="${esc(item.id)}"><span>${esc(item.code)}</span><strong>${number(item.latest,2)}</strong><small>${esc(item.currency)}・${esc(item.asOf)}</small></button>`).join("");
    function render(){cards.querySelectorAll("[data-currency-index]").forEach(btn=>btn.classList.toggle("active",btn.dataset.currencyIndex===selected.id));interactiveLineChart(chart,series,view,selected.name,{digits:2,valueLabel:"指數",minimum:5},next=>{view=next;render();});}
    cards.addEventListener("click",event=>{const btn=event.target.closest("[data-currency-index]");if(!btn)return;selected=items.find(item=>item.id===btn.dataset.currencyIndex)||selected;series=selected.rows.slice();view=periodWindow(series,period);render();});
    render();
  }

  function initBonds(data) {
    const rows=data.treasuries,latest=rows.at(-1),previous=rows.at(-2),tenors=data.treasuryTenors,panel=$("bondChartPanel"),chart=$("yieldCurve");
    $("bondHeaderAsOf").textContent=`最新資料日：${latest.date}`;$("bondAsOf").textContent=latest.date;
    $("yieldCards").innerHTML=tenors.map(item=>{const value=latest.rates[item.key],prior=previous?.rates[item.key],bp=value!=null&&prior!=null?(value-prior)*100:null;return `<div class="yield-card"><span>${esc(item.label)}</span><strong>${number(value,2)}%</strong><small class="${tone(bp)}">${bp==null?"—":`${bp>0?"+":""}${number(bp,1)} bp`}</small></div>`}).join("");
    const groups={SHORT:["1M","1.5M","2M","3M","4M","6M","1Y"],MID:["2Y","3Y","5Y","7Y"],LONG:["10Y","20Y","30Y"]};
    const defaultKeys=["3M","5Y","10Y"],colors=["#3b5bdb","#e08b2e","#18a286","#c94d74","#845ef7","#7a8698","#d9480f","#2f9e44","#ae3ec9","#0c8599","#f08c00","#6741d9","#c92a2a","#087f5b"];
    let activeKeys=defaultKeys.slice(),visibleKeys=defaultKeys.slice(),range="DEFAULT",view={start:Math.max(0,rows.length-260),end:rows.length};
    function rowsFor(key){return rows.map(row=>({date:row.date,close:row.rates[key]}));}
    function renderMultiSeries(){
      const selected=activeKeys.filter(key=>visibleKeys.includes(key)).map(key=>({key,label:(tenors.find(item=>item.key===key)||{}).label||key,rows:rowsFor(key),color:colors[activeKeys.indexOf(key)%colors.length]})).filter(series=>series.rows.some(row=>Number.isFinite(row.close)));
      const visibleRows=rows.slice(view.start,view.end),values=selected.flatMap(series=>visibleRows.map(row=>Number(row.rates[series.key])).filter(Number.isFinite));
      if(!values.length){chart.innerHTML='<div class="chart-empty">目前沒有可顯示的殖利率資料</div>';return;}
      const W=920,H=360,L=62,R=74,T=20,B=40,min=Math.min(...values),max=Math.max(...values),pad=(max-min||.5)*.08;let lo=min-pad,hi=max+pad;
      const x=i=>L+i*(W-L-R)/Math.max(1,visibleRows.length-1),y=value=>T+(hi-value)*(H-T-B)/(hi-lo);
      const grid=[0,.2,.4,.6,.8,1].map(p=>{const yy=T+p*(H-T-B),v=hi-p*(hi-lo);return `<line class="chart-grid" x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}"/><text class="chart-label" x="${L-8}" y="${yy+4}" text-anchor="end">${number(v,2)}%</text>`;}).join("");
      const ticks=[0,.25,.5,.75,1].map(p=>{const i=Math.min(visibleRows.length-1,Math.round(p*(visibleRows.length-1))),xx=x(i);return `<line class="chart-grid" x1="${xx}" x2="${xx}" y1="${T}" y2="${H-B}"/><text class="chart-label" x="${xx}" y="${H-10}" text-anchor="${p===0?"start":p===1?"end":"middle"}">${visibleRows[i]?.date||""}</text>`;}).join("");
      const paths=selected.map(series=>{const path=visibleRows.map((row,i)=>Number.isFinite(row.rates[series.key])?`${i?"L":"M"}${x(i).toFixed(1)},${y(Number(row.rates[series.key])).toFixed(1)}`:"").filter(Boolean).join(" ");return `<path d="${path}" fill="none" stroke="${series.color}" stroke-width="2.4" vector-effect="non-scaling-stroke"/>`;}).join("");
      chart.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="美國公債各天期殖利率歷史走勢">${grid}${ticks}${paths}<g id="bondHover" visibility="hidden"><line id="bondCrossV" class="chart-crosshair" y1="${T}" y2="${H-B}"/></g><rect id="bondHit" x="${L}" y="${T}" width="${W-L-R}" height="${H-T-B}" fill="transparent"/></svg><div class="chart-tooltip" hidden></div>`;
      $("bondLegend").innerHTML=activeKeys.map((key,index)=>{const label=(tenors.find(item=>item.key===key)||{}).label||key;return `<button class="bond-legend-toggle${visibleKeys.includes(key)?" active":""}" data-bond-key="${esc(key)}" aria-pressed="${visibleKeys.includes(key)}"><i style="--legend:${colors[index%colors.length]}"></i>${esc(label)}</button>`;}).join("");
      $("bondLegend").onclick=event=>{const button=event.target.closest("[data-bond-key]");if(!button)return;const key=button.dataset.bondKey;if(visibleKeys.includes(key)){if(visibleKeys.length===1)return;visibleKeys=visibleKeys.filter(item=>item!==key);}else visibleKeys=[...visibleKeys,key];renderMultiSeries();};
      const svg=chart.querySelector("svg"),hit=chart.querySelector("#bondHit"),hover=chart.querySelector("#bondHover"),cross=chart.querySelector("#bondCrossV"),tip=chart.querySelector(".chart-tooltip");
      hit.addEventListener("pointermove",event=>{const rect=svg.getBoundingClientRect(),px=(event.clientX-rect.left)*W/rect.width,ratio=Math.max(0,Math.min(1,(px-L)/(W-L-R))),index=Math.min(visibleRows.length-1,Math.round(ratio*(visibleRows.length-1))),row=visibleRows[index],cx=x(index);cross.setAttribute("x1",cx);cross.setAttribute("x2",cx);hover.setAttribute("visibility","visible");tip.hidden=false;tip.classList.toggle("left",ratio>.68);tip.style.left=`${cx/W*rect.width}px`;tip.style.top=`${(T+35)/H*rect.height}px`;tip.innerHTML=`<strong>${esc(row.date)}</strong>${selected.map(series=>`<div class="chart-tooltip-row"><span>${esc(series.label)}</span><span>${number(row.rates[series.key],2)}%</span></div>`).join("")}`;});
      hit.addEventListener("pointerleave",()=>{hover.setAttribute("visibility","hidden");tip.hidden=true;});
    }
    function setRange(next){range=next;activeKeys=next==="DEFAULT"?defaultKeys.slice():next==="ALL"?tenors.map(item=>item.key):groups[next].slice();visibleKeys=activeKeys.slice();document.querySelectorAll("#bondRanges [data-bond-range]").forEach(btn=>btn.classList.toggle("active",btn.dataset.bondRange===range));renderMultiSeries();}
    function zoom(factor){const span=view.end-view.start,nextSpan=Math.max(20,Math.min(rows.length,Math.round(span*factor))),center=(view.start+view.end)/2;view=clampWindow(rows.length,center-nextSpan/2,center+nextSpan/2,20);renderMultiSeries();}
    $("bondRanges").addEventListener("click",event=>{const button=event.target.closest("[data-bond-range]");if(button)setRange(button.dataset.bondRange);});$("bondZoomIn").addEventListener("click",()=>zoom(.75));$("bondZoomOut").addEventListener("click",()=>zoom(1.3));$("bondResetZoom").addEventListener("click",()=>{view={start:Math.max(0,rows.length-260),end:rows.length};renderMultiSeries();});bindExpandedPanel(panel,$("bondFullscreen"),renderMultiSeries);renderMultiSeries();
    const spread=(a,b)=>latest.rates[a]!=null&&latest.rates[b]!=null?(latest.rates[a]-latest.rates[b])*100:null,s210=spread("10Y","2Y"),s310=spread("10Y","3M");
    $("bondFacts").innerHTML=[["10 年期",`${number(latest.rates["10Y"],2)}%`],["2Y–10Y 利差",`${s210>0?"+":""}${number(s210,1)} bp`],["3M–10Y 利差",`${s310>0?"+":""}${number(s310,1)} bp`],["曲線狀態",s210==null?"—":s210<0?"2Y–10Y 倒掛":Math.abs(s210)<25?"曲線趨平":"正斜率"]].map(([k,v])=>`<div class="fact"><span>${k}</span><strong>${esc(v)}</strong></div>`).join("");
    $("bondTableBody").innerHTML=rows.slice().reverse().slice(0,10).map(row=>`<tr><td>${row.date}</td>${["3M","2Y","5Y","10Y","30Y"].map(key=>`<td>${number(row.rates[key],2)}%</td>`).join("")}</tr>`).join("");
  }

  async function initPage(){try{const data=await loadData(),page=document.body.dataset.marketPage;if(page==="indices")initIndices(data);if(page==="forex")initForex(data);if(page==="bonds")initBonds(data);}catch(error){showError(error);}}
  // 頁面元素都位於此 script 之前；不等待可能受外部會員 CDN 影響的 DOMContentLoaded。
  setTimeout(initPage,0);
})();
