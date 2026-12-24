// page-eval-style.mjs — el estilo de la sección Evals del tablero (spec 044, R41, R42).
// Responsabilidad ÚNICA: cómo se ven el resumen, las tarjetas, la ventana modal, la tabla de corridas, el
// detalle y el formulario. Razón de cambio: el diseño de esa sección.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.
//
// Misma dirección que `page-style.mjs`: su paleta (variables), profundidad solo con bordes y espaciado en la
// escala 4/8/12/16/24. Los colores de estado van con prefijo `t-` para no teñir el contenido de una tarjeta.

const LAYOUT = `
#evals{overflow-wrap:anywhere}
.eval-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin:-4px 0 16px}
.eval-help{margin:0;color:var(--graphite-2);max-width:80ch}.eval-head>.eval-btn{flex:none}
.eval-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.eval-tile{border:1px solid var(--rule);border-radius:8px;padding:12px 16px;background:var(--sheet-2);min-width:0}
.eval-tile-label{font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;color:var(--graphite-3)}
.eval-tile-value{font:600 22px/1.3 var(--mono);letter-spacing:-.02em;margin-top:4px}
.eval-tile-hint{font-size:12px;color:var(--graphite-2);margin-top:4px}
.eval-msg{margin:12px 0 0;padding:8px 12px;border-radius:6px;font-size:13px;background:var(--stamp-wash);color:var(--stamp)}
.eval-msg.fail{background:var(--pen-wash);color:var(--pen)}
.eval-group>.label{margin:24px 0 12px}.eval-content>.label{margin:32px 0 8px}
.eval-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:16px;align-items:stretch}
.eval-card{display:flex;flex-direction:column;gap:8px;min-width:0;border:1px solid var(--rule-strong);border-radius:8px;padding:16px;background:var(--sheet)}
.eval-card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.eval-info,.eval-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.eval-name{font-size:15px;line-height:1.35}
.eval-desc{margin:0;font-size:13px;line-height:1.5;min-height:39px;color:var(--graphite-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.eval-state{display:flex;align-items:baseline;gap:8px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.eval-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--graphite-4);transform:translateY(-1px)}
.t-ok{color:var(--stamp)}.t-warn{color:var(--tape)}.t-fail{color:var(--pen)}.t-ink{color:var(--ink)}.t-mute{color:var(--graphite-3)}
.eval-dot.t-ok{background:var(--stamp)}.eval-dot.t-warn{background:var(--tape)}.eval-dot.t-fail{background:var(--pen)}
.eval-dot.t-ink{background:var(--ink);animation:pulse 1.4s ease-in-out infinite}
.bar.t-ok>i{background:var(--stamp)}.bar.t-warn>i{background:var(--tape)}.bar.t-fail>i{background:var(--pen)}
.bar.t-ink>i{background:var(--ink)}.bar.t-base>i,.bar.t-mute>i{background:var(--graphite-4)}
.eval-card .bar{margin-top:0}.eval-card-foot{display:flex;flex-wrap:wrap;gap:8px;margin-top:auto;padding-top:8px}
.eval-notice{font-size:12px;color:var(--graphite-2);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px}
.eval-menu,.eval-list,.eval-evidence{border:0;margin:0;background:transparent}
.eval-menu{position:relative;flex:none}
.eval-menu>summary{padding:0;width:28px;height:28px;justify-content:center;border:1px solid transparent;border-radius:6px;font-weight:700;color:var(--graphite-2)}
.eval-menu>summary::after{content:none}.eval-menu[open]>summary{border-color:var(--rule-strong);background:var(--sheet-2)}
.eval-menu>.body{position:absolute;right:0;top:32px;z-index:5;width:min(320px,80vw);padding:8px;border:1px solid var(--rule-strong);border-radius:8px;background:var(--sheet-2);display:flex;flex-direction:column;gap:4px}
.eval-menu-item{padding:4px}.eval-menu-item .eval-btn{width:100%;text-align:left;background:var(--sheet)}
.eval-menu-help{font-size:12px;line-height:1.4;color:var(--graphite-3);margin:4px 0 0}
.eval-list>summary,.eval-evidence>summary{padding:4px 0;gap:4px;color:var(--ink);font-size:12px;font-weight:600}
.eval-list>summary:hover,.eval-evidence>summary:hover{background:transparent}
.eval-list>summary::after,.eval-evidence>summary::after{margin-left:4px;color:inherit}.eval-list>.body,.eval-evidence>.body{padding:0}
.eval-tests{list-style:none;padding:0;margin:0}
.eval-test{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:8px;padding:8px 0;margin:0;border-top:1px solid var(--rule)}
.eval-test-name{flex:1 1 180px;min-width:0;font-size:13px}.eval-description{color:var(--graphite-3)}.eval-test .eval-actions{flex:0 1 auto}
.eval-row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 12px;padding:8px 0;border-bottom:1px solid var(--rule)}
.eval-btn{font:inherit;font-size:13px;white-space:nowrap;padding:6px 12px;border-radius:6px;border:1px solid var(--rule-strong);background:var(--sheet-2);color:var(--graphite);cursor:pointer}
.eval-btn:hover{border-color:var(--ink);color:var(--ink)}.eval-btn:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.eval-btn.primary{background:var(--ink);border-color:var(--ink);color:var(--sheet);font-weight:600}.eval-btn.primary:hover{filter:brightness(.9)}
.eval-btn:disabled{opacity:.6;cursor:progress}.eval-btn[title]:disabled{cursor:not-allowed}.eval-btn.sm{padding:2px 8px;font-size:12px}
.eval-proposal,.eval-optimization{border-top:1px solid var(--rule);padding-top:12px;overflow-wrap:anywhere}
.eval-optimization .small{font-variant-numeric:tabular-nums}.eval-proposal label{cursor:pointer;display:flex;gap:8px}
.eval-proposal input{accent-color:var(--ink)}.eval-proposal p,.eval-optimization p{margin:8px 0;white-space:pre-wrap}
.eval-candidate{margin-top:8px}.eval-candidate>.eval-btn{margin-top:8px}.eval-err{color:var(--pen)}
.eval-sets{display:flex;flex-wrap:wrap;gap:4px}.eval-sets .pill.ok{color:var(--stamp);background:var(--stamp-wash);border-color:transparent}
.eval-sets .pill.warn,.eval-episode .pill.warn{color:var(--tape);background:var(--tape-wash);border-color:transparent}
.eval-episode .pill.ok{color:var(--stamp);background:var(--stamp-wash);border-color:transparent}
.eval-split.eval-input{padding:2px 8px;font-size:12px}.eval-proposal-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.eval-agree{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:4px}.eval-btn.on{background:var(--ink);border-color:var(--ink);color:var(--sheet)}
.eval-sides{margin:8px 0;padding:8px 12px;border-radius:6px;background:var(--sheet-2);font-size:13px}.eval-sides .warn,.eval-test-name .warn{color:var(--tape)}
.eval-episodes{display:flex;flex-direction:column;gap:8px}.eval-episode>.body{display:flex;flex-direction:column;gap:12px}
.eval-episode>summary{gap:8px}.eval-episode-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.eval-episode>summary>.small,.eval-episode>summary>.pill{flex:none}
.eval-diff{margin:4px 0 8px;padding:8px;border-radius:6px;background:var(--paper);border:1px solid var(--rule);font:12px/1.4 var(--mono);overflow:auto;max-height:240px}
#evals .ok{color:var(--stamp)}#evals .fail{color:var(--pen)}#evals .warn{color:var(--tape)}`;

const MODAL = `
.eval-backdrop{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(5,8,12,.64)}
.eval-modal{width:min(560px,100%);max-height:calc(100vh - 48px);overflow:auto;display:flex;flex-direction:column;gap:16px;padding:24px;background:var(--sheet);border:1px solid var(--rule-strong);border-radius:12px;outline:0}
.eval-modal.wide{width:min(880px,100%)}.eval-modal.form{width:min(720px,100%)}
.eval-modal-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.eval-modal-title{margin:0;font-size:18px;line-height:1.3;letter-spacing:-.01em}
.eval-x{border-color:transparent;background:transparent;padding:4px 8px;color:var(--graphite-3)}
.eval-modal p{margin:0}.eval-steps .label{margin:0 0 8px}.eval-steps ol{margin:0;padding-left:20px;color:var(--graphite-2)}
.eval-cost{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;padding:12px 16px;border-radius:8px;border:1px solid var(--rule);background:var(--sheet-2)}
.eval-cost-label{font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;color:var(--graphite-3)}
.eval-cost-value{font:600 22px/1.2 var(--mono);letter-spacing:-.02em}.eval-cost>.small{flex-basis:100%}
.eval-facts{font-size:12px;color:var(--graphite-2)}.eval-orders{display:flex;flex-direction:column;gap:4px}.eval-orders .label{margin:0}
.eval-tools{display:flex;flex-direction:column;gap:4px}.eval-tools-choice{display:flex;flex-direction:column;gap:8px}
.eval-note{font-size:12px;color:var(--graphite-2);border-left:2px solid var(--tape);padding:4px 12px}
.eval-modal>*{flex:none}
.eval-modal-actions{position:sticky;bottom:-24px;display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:-24px;padding:16px 0 24px;border-top:1px solid var(--rule);background:var(--sheet)}
.eval-modal-actions>.small{margin-right:auto}
.eval-field{display:flex;flex-direction:column;gap:4px;min-width:0}.eval-field-label{font-weight:600;font-size:13px}
.eval-field-help{font-size:12px;color:var(--graphite-3)}.eval-field-error{font-size:12px;color:var(--pen)}.eval-field-warn{font-size:12px;color:var(--tape)}
.eval-input{font:inherit;font-size:13px;width:100%;min-width:0;padding:8px 12px;border-radius:6px;border:1px solid var(--rule-strong);background:var(--paper);color:var(--graphite)}
textarea.eval-input{resize:vertical}select.eval-input{width:auto;flex:none}.eval-input.mono{font-family:var(--mono);font-size:12px}
.eval-input:focus-visible{outline:2px solid var(--ink);outline-offset:1px}.eval-input.bad{border-color:var(--pen)}
.eval-field[hidden]{display:none}.eval-field-row{display:flex;gap:8px;align-items:flex-start}.eval-field-row>.eval-btn{flex:none}
.eval-field-stack{flex:1;display:flex;flex-direction:column;gap:4px;min-width:0}
.eval-field>.eval-btn{align-self:flex-start}.eval-toggle{display:flex;gap:8px;align-items:center;cursor:pointer;font-size:13px}
.eval-toggle input{accent-color:var(--ink)}.eval-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.eval-chips{display:flex;flex-wrap:wrap;gap:8px}
.eval-chip{display:inline-flex;align-items:center;gap:4px;padding:0 0 0 8px;border:1px solid var(--rule);border-radius:6px;background:var(--sheet-2)}`;

const RUNS = `
.eval-table-wrap{overflow-x:auto;container-type:inline-size}.eval-table{width:100%;border-collapse:collapse;font-size:13px}
.eval-table th{text-align:left;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;color:var(--graphite-3);padding:8px 12px;border-bottom:1px solid var(--rule-strong);white-space:nowrap}
.eval-table td{padding:12px;border-bottom:1px solid var(--rule);vertical-align:top;overflow-wrap:break-word}
.eval-run>td:nth-child(3),.eval-run>td:nth-child(4){white-space:nowrap}.eval-run>td:nth-child(2){min-width:152px}
.eval-table thead th:last-child,.eval-run>td:last-child{position:sticky;right:0;background:var(--sheet)}
@media (max-width:1400px){.eval-table th,.eval-table td{padding-left:8px;padding-right:8px}.eval-run>td:nth-child(2){min-width:128px}.eval-run>td:nth-child(3) .pill{display:none}.eval-run .eval-actions .eval-btn{font-size:12px;padding:4px 8px}.eval-metric{min-width:150px}.eval-table thead th:last-child,.eval-run>td:last-child{box-shadow:-1px 0 0 var(--rule)}}
.eval-table tr.open>td,.eval-table tr.open>td:last-child{background:var(--sheet-2);border-bottom-color:transparent}
.eval-table time{color:var(--graphite-2);white-space:nowrap;font-variant-numeric:tabular-nums}
.eval-table td:last-child .eval-actions{justify-content:flex-end;flex-wrap:nowrap}.eval-cost-cell{font-family:var(--mono);font-size:12px;white-space:nowrap}
.eval-metric{min-width:168px;max-width:280px}.eval-metric-text{font-weight:600;font-variant-numeric:tabular-nums}
.bar.mini{height:4px;margin-top:4px}.pill.mute{color:var(--graphite-3)}.pill.warn{color:var(--tape);background:var(--tape-wash);border-color:transparent}
.eval-detail-row>td{padding:0 0 16px;background:var(--sheet-2)}
.eval-detail{position:sticky;left:0;box-sizing:border-box;width:100cqw;max-width:100%;display:flex;flex-direction:column;gap:16px;padding:16px 24px 24px;border:1px solid var(--rule-strong);border-radius:8px;background:var(--sheet)}
.eval-detail-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.eval-verdict{display:inline-block;line-height:1.4;font-size:14px}
.eval-detail-head .eval-verdict{font-size:19px}.eval-verdict-text{display:block;margin-top:4px}
.eval-meta{font-size:12px;color:var(--graphite-3);margin-top:4px}
.eval-compare{display:grid;gap:8px;padding:16px;border:1px solid var(--rule);border-radius:8px;background:var(--sheet-2)}
.eval-compare-row{display:grid;grid-template-columns:168px minmax(0,1fr) 112px;gap:12px;align-items:center}
.eval-compare-label{font-weight:600}.eval-compare-value{font:600 13px var(--mono);text-align:right;white-space:nowrap}
.bar.compare{height:10px;margin:0;border-radius:5px;background:var(--sheet)}.bar.compare>i{border-radius:5px}
.eval-contrib{font-size:16px;font-weight:600;margin-top:4px}.eval-compare-none{font:600 22px var(--mono);color:var(--graphite-3)}
.eval-groups{list-style:none;padding:0;margin:8px 0 0;display:flex;flex-direction:column;gap:8px}
.eval-groups li{display:grid;grid-template-columns:120px minmax(0,1fr);gap:12px;align-items:baseline;margin:0}.eval-groups .pill{text-align:center}
.pill.tag-gain{color:var(--stamp);background:var(--stamp-wash);border-color:transparent}
.pill.tag-same,.pill.tag-flaky{color:var(--tape);background:var(--tape-wash);border-color:transparent}
.pill.tag-never,.pill.tag-worse,.pill.tag-unmet{color:var(--pen);background:var(--pen-wash);border-color:transparent}
.eval-improve{display:flex;align-items:center;gap:12px;margin-top:12px}.eval-improve .eval-btn{flex:none}
.eval-mark{font-weight:700}.eval-table .eval-cell-mark{text-align:center;width:64px}
.eval-evidence blockquote,.eval-check blockquote,.eval-critique{margin:4px 0 8px;padding:4px 12px;border-left:2px solid var(--rule-strong);color:var(--graphite-2);white-space:pre-wrap}
.eval-answer>summary{font-weight:600}.eval-trial pre{white-space:pre-wrap;background:var(--paper);padding:12px;border-radius:6px;margin:8px 0}
.eval-trial ul{list-style:none;padding:0}.eval-trial .mono{color:var(--graphite-2)}.eval-check{font-size:13px;margin:4px 0}
.eval-trial>div.small:first-of-type{font-weight:600}.eval-status{color:var(--graphite-2);font-variant-numeric:tabular-nums}
.eval-why b{color:var(--pen)}.eval-why ul,.eval-hints ul{margin:4px 0;padding-left:20px}
.eval-hints{background:var(--sheet-2);padding:12px 16px;border-radius:8px}.eval-hints button{margin-top:8px}
@media (max-width:820px){.eval-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.eval-compare-row{grid-template-columns:minmax(0,1fr)}.eval-options{grid-template-columns:minmax(0,1fr)}}`;

export const EVAL_STYLE = LAYOUT + MODAL + RUNS;
