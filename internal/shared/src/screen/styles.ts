/** The screens' stylesheet: the dashboard's tokens, fonts and shadcn components' styles (see page.ts). */

export const CSS = `
@font-face{font-family:"Plus Jakarta Sans Variable";font-style:normal;font-display:swap;font-weight:200 800;src:url(/apps/_kit/jakarta-latin.woff2) format("woff2-variations");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:"Plus Jakarta Sans Variable";font-style:normal;font-display:swap;font-weight:200 800;src:url(/apps/_kit/jakarta-latin-ext.woff2) format("woff2-variations");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Inter Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url(/apps/_kit/inter-latin.woff2) format("woff2-variations");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:"Inter Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url(/apps/_kit/inter-latin-ext.woff2) format("woff2-variations");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Google Sans Arabic";font-style:normal;font-display:swap;font-weight:400 700;src:url(/apps/_kit/google-sans-arabic.woff2) format("woff2");unicode-range:U+0600-06FF,U+0750-077F,U+0870-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC,U+102E0-102FB,U+10E60-10E7E}
:root{color-scheme:light;--brand-deep:#040f10;--brand-citrus:#e3f631;--background:#f8f9fa;--foreground:#040f10;--card:#ffffff;--card-foreground:#040f10;--popover:#ffffff;--popover-foreground:#040f10;--primary:#040f10;--primary-foreground:#f3f0e6;--secondary:#eceef0;--secondary-foreground:#040f10;--muted:#f0f1f3;--muted-foreground:#4d6163;--accent:#eef3d2;--accent-foreground:#040f10;--destructive:#b42318;--success:#3d6b12;--warning:#9a5b00;--border:#e3e5e8;--input:#d5d9dd;--ring:#7f9f17;--highlight:#e3f631;--highlight-foreground:#040f10;--shell:#020a0b;--shell-foreground:#eeece4;--radius:0.75rem}
:root[data-theme=dark]{color-scheme:dark;--background:#010505;--foreground:#eeece4;--card:#030a0b;--card-foreground:#eeece4;--popover:#0b1718;--popover-foreground:#eeece4;--primary:#e3f631;--primary-foreground:#040f10;--secondary:#0e1c1d;--secondary-foreground:#eeece4;--muted:#0c1a1b;--muted-foreground:#9fb2b2;--accent:#102223;--accent-foreground:#eeece4;--destructive:#f97066;--success:#a4cc1e;--warning:#f5b544;--border:#142627;--input:#1c3334;--ring:#a4cc1e;--highlight:#e3f631;--highlight-foreground:#040f10;--shell:#010505;--shell-foreground:#eeece4}
:root{--font-sans:"Plus Jakarta Sans Variable","Google Sans Arabic",ui-sans-serif,system-ui,sans-serif;--font-body:"Inter Variable","Google Sans Arabic",ui-sans-serif,system-ui,sans-serif;--font-mono:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,"Liberation Mono","Courier New",monospace;--focus:0 0 0 3px color-mix(in oklab,var(--ring) 30%,transparent);--focus-bad:0 0 0 3px color-mix(in oklab,var(--destructive) 20%,transparent);--card-ring:color-mix(in oklab,var(--foreground) 8%,transparent);--raised:inset 0 1px 0 rgb(255 255 255/.7),inset 0 0 0 1px rgb(0 0 0/.04),0 1px 2px rgb(0 0 0/.06);--primary-shadow:inset 0 1px 0 rgb(255 255 255/.22),inset 0 -1px 0 rgb(0 0 0/.35);--danger-shadow:inset 0 1px 0 rgb(255 255 255/.5),inset 0 0 0 1px rgb(0 0 0/.03);--danger-bg:color-mix(in oklab,var(--destructive) 10%,transparent);--danger-hover:color-mix(in oklab,var(--destructive) 20%,transparent);--tile:var(--brand-deep);--tile-shadow:inset 0 1px 0 rgb(255 255 255/.18),inset 0 -1px 0 rgb(0 0 0/.35),0 10px 28px -10px rgb(4 15 16/.45),0 0 2.5rem 1.25rem color-mix(in oklab,var(--brand-citrus) 30%,transparent);--chevron:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%234d6163' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 9l4 -4l4 4'/%3E%3Cpath d='M16 15l-4 4l-4 -4'/%3E%3C/svg%3E");--check:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23f3f0e6' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12l5 5l10 -10'/%3E%3C/svg%3E")}
:root[data-theme=dark]{--focus-bad:0 0 0 3px color-mix(in oklab,var(--destructive) 40%,transparent);--card-ring:color-mix(in oklab,var(--foreground) 10%,transparent);--raised:inset 0 1px 0 rgb(255 255 255/.1),inset 0 0 0 1px rgb(255 255 255/.04),0 1px 2px rgb(0 0 0/.3);--primary-shadow:inset 0 1px 0 rgb(255 255 255/.5),inset 0 -1px 0 rgb(0 0 0/.2);--danger-shadow:inset 0 1px 0 rgb(255 255 255/.08),inset 0 0 0 1px rgb(255 255 255/.03);--danger-bg:color-mix(in oklab,var(--destructive) 20%,transparent);--danger-hover:color-mix(in oklab,var(--destructive) 30%,transparent);--tile:rgb(255 255 255/.06);--tile-shadow:inset 0 1px 0 rgb(255 255 255/.14),inset 0 0 0 1px rgb(255 255 255/.06),0 10px 28px -10px rgb(0 0 0/.7),0 0 2.5rem 1.25rem color-mix(in oklab,var(--brand-citrus) 12%,transparent);--chevron:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%239fb2b2' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 9l4 -4l4 4'/%3E%3Cpath d='M16 15l-4 4l-4 -4'/%3E%3C/svg%3E");--check:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23040f10' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12l5 5l10 -10'/%3E%3C/svg%3E")}
*,::before,::after{box-sizing:border-box}
html{font-family:var(--font-sans);line-height:1.5;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;-webkit-text-size-adjust:100%}
@media (width>=48rem){html{font-size:93.75%}}
body{margin:0;background:var(--background);color:var(--foreground);font-size:.875rem;line-height:1.25rem}
h1,h2,h3,p{margin:0}
p{font-family:var(--font-body)}
strong{font-weight:600}
button,input,select,textarea{font:inherit;color:inherit;letter-spacing:inherit}
button:not(:disabled){cursor:pointer}
[hidden]{display:none!important}
main{width:100%;max-width:48rem;margin-inline:auto;padding:1.25rem 1rem 2rem;display:flex;flex-direction:column;gap:1.25rem}
main.wide{max-width:64rem}
@media (width>=48rem){main{padding:1.5rem 1.5rem 2.5rem}}
.head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:.75rem 1rem}
h1{font-size:1.25rem;line-height:1.75rem;font-weight:700;letter-spacing:-.025em}
@media (width>=48rem){h1{font-size:1.5rem;line-height:2rem}}
.head p{color:var(--muted-foreground)}
.head-main{display:flex;align-items:flex-start;gap:.5rem;min-width:0}
.btn.icon{width:2rem;padding:0}
.btn.icon svg{width:1rem;height:1rem}
.btn.back{margin-inline-start:-.25rem;margin-top:-.125rem}
@media (width>=48rem){.btn.back{margin-top:0}}
[dir=rtl] .btn.back svg{transform:scaleX(-1)}
.pager{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem .75rem;padding-inline:1rem}
.card>.list+.pager{padding-top:.75rem;border-top:1px solid var(--border)}
.card{display:flex;flex-direction:column;gap:.75rem;padding-block:1rem;overflow:hidden;border-radius:calc(var(--radius)*1.8);background:var(--card);color:var(--card-foreground);box-shadow:0 0 0 1px var(--card-ring),0 1px 2px 0 rgb(0 0 0/.05)}
.card.inset{border:1px solid var(--border);border-radius:calc(var(--radius)*1.4);box-shadow:none}
.card:has(>.list:first-child){padding-top:0}
.card:has(>.list:last-child){padding-bottom:0}
.card-header{display:grid;gap:.25rem;padding-inline:1rem}
.card-title{font-size:1rem;line-height:1.5rem;font-weight:600}
.card-description,.hint{font-family:var(--font-body);color:var(--muted-foreground)}
.hint.bad{color:var(--destructive)}
.card-content{padding-inline:1rem;display:flex;flex-direction:column;gap:1.25rem}
.card-footer{display:flex;align-items:center;justify-content:flex-end;gap:.5rem;padding:1rem 1rem 0;border-top:1px solid var(--border)}
.grid2{display:grid;gap:1.25rem;align-items:start}
@media (width>=40rem){.grid2{grid-template-columns:repeat(2,minmax(0,1fr))}}
.field{display:flex;flex-direction:column;gap:.75rem;min-width:0}
.field>label,.label{font-size:.875rem;line-height:1;font-weight:500}
.input,.select{display:block;width:100%;min-width:0;height:2rem;padding:.25rem .75rem;border:1px solid transparent;border-radius:var(--radius);background-color:color-mix(in oklab,var(--input) 50%,transparent);font-size:1rem;line-height:1.5rem;outline:none;transition:color .15s,box-shadow .15s,background-color .15s}
@media (width>=48rem){.input,.select{font-size:.875rem;line-height:1.25rem}}
textarea.input{height:auto;min-height:4rem;padding-block:.75rem;resize:none;field-sizing:content}
.input::placeholder{color:var(--muted-foreground);opacity:1}
.input:focus-visible,.select:focus-visible{border-color:var(--ring);box-shadow:var(--focus)}
.input[aria-invalid=true],.select[aria-invalid=true]{border-color:var(--destructive);box-shadow:var(--focus-bad)}
:root[data-theme=dark] .input[aria-invalid=true],:root[data-theme=dark] .select[aria-invalid=true]{border-color:color-mix(in oklab,var(--destructive) 50%,transparent)}
.input:disabled,.select:disabled{opacity:.5;cursor:not-allowed}
.select{appearance:none;padding-inline-end:2rem;background-image:var(--chevron);background-repeat:no-repeat;background-position:right .625rem center;background-size:1rem}
[dir=rtl] .select{background-position:left .625rem center}
input[type=checkbox]{appearance:none;flex-shrink:0;width:1rem;height:1rem;margin:0;border:1px solid transparent;border-radius:5px;background:color-mix(in oklab,var(--input) 90%,transparent) center/.875rem no-repeat;outline:none;vertical-align:middle;transition:box-shadow .15s}
input[type=checkbox]:checked{border-color:var(--primary);background-color:var(--primary);background-image:var(--check)}
input[type=checkbox]:focus-visible{border-color:var(--ring);box-shadow:var(--focus)}
.btn{--sh:var(--primary-shadow);display:inline-flex;flex-shrink:0;align-items:center;justify-content:center;gap:.375rem;height:2rem;padding:0 .75rem;border:1px solid transparent;border-radius:var(--radius);background-clip:padding-box;background-color:var(--primary);background-image:linear-gradient(180deg,transparent 63.53%,rgb(255 255 255/.15) 100%);color:var(--primary-foreground);font-size:.875rem;line-height:1.25rem;font-weight:600;white-space:nowrap;text-decoration:none;user-select:none;outline:none;box-shadow:var(--ring-sh,0 0 #0000),var(--sh);transition:all .15s cubic-bezier(.4,0,.2,1)}
.btn:hover{background-color:color-mix(in oklab,var(--primary) 85%,transparent)}
.btn:active{transform:translateY(1px);--sh:inset 0 2px 0 rgb(0 0 0/.35)}
.btn:focus-visible{border-color:var(--ring);--ring-sh:var(--focus)}
.btn:disabled{pointer-events:none;opacity:.5}
.btn.outline{--sh:var(--raised);border-color:var(--border);background:var(--card);color:var(--foreground)}
.btn.outline:hover{background:var(--muted)}
:root[data-theme=dark] .btn.outline{background:transparent}
:root[data-theme=dark] .btn.outline:hover{background:color-mix(in oklab,var(--input) 30%,transparent)}
.btn.ghost{--sh:0 0 #0000;background:transparent;color:var(--foreground)}
.btn.ghost:hover{background:var(--muted)}
:root[data-theme=dark] .btn.ghost:hover{background:color-mix(in oklab,var(--muted) 50%,transparent)}
.btn.destructive{--sh:var(--danger-shadow);background:var(--danger-bg);color:var(--destructive)}
.btn.destructive:hover{background:var(--danger-hover)}
.btn.destructive:focus-visible{border-color:color-mix(in oklab,var(--destructive) 40%,transparent);--ring-sh:var(--focus-bad)}
.btn.outline:active{--sh:var(--raised)}
.btn.destructive:active{--sh:var(--danger-shadow)}
.btn.ghost:active{--sh:0 0 #0000}
.btn.sm{height:1.75rem;gap:.25rem;padding:0 .625rem}
.badge{display:inline-flex;align-items:center;justify-content:center;gap:.25rem;width:fit-content;height:1.25rem;flex-shrink:0;padding:.125rem .5rem;overflow:hidden;border:1px solid transparent;border-radius:calc(var(--radius)*2.2);background:var(--secondary);color:var(--secondary-foreground);font-size:.75rem;line-height:1rem;font-weight:500;white-space:nowrap}
.badge.success{background:color-mix(in oklab,var(--success) 15%,transparent);color:var(--success)}
.badge.warning{background:transparent;border-color:color-mix(in oklab,var(--warning) 40%,transparent);color:var(--warning)}
.badge.destructive{background:var(--danger-bg);color:var(--destructive)}
.badge.outline{background:transparent;border-color:var(--border);color:var(--foreground)}
.seg{display:inline-flex;align-items:center;width:fit-content;height:2rem;padding:.25rem;border-radius:var(--radius);background:var(--muted);color:var(--muted-foreground)}
.seg button{display:inline-flex;flex:1;align-items:center;justify-content:center;height:calc(100% - 1px);padding:.25rem .75rem;border:1px solid transparent;border-radius:calc(var(--radius)*.8);background:transparent;color:color-mix(in oklab,var(--foreground) 60%,transparent);font-size:.875rem;line-height:1.25rem;font-weight:500;white-space:nowrap;outline:none;transition:all .15s}
.seg button:hover{color:var(--foreground)}
.seg button[aria-pressed=true]{background:var(--background);color:var(--foreground)}
.seg button:focus-visible{border-color:var(--ring);box-shadow:0 0 0 3px color-mix(in oklab,var(--ring) 50%,transparent)}
:root[data-theme=dark] .seg button{color:var(--muted-foreground)}
:root[data-theme=dark] .seg button:hover,:root[data-theme=dark] .seg button[aria-pressed=true]{color:var(--foreground)}
:root[data-theme=dark] .seg button[aria-pressed=true]{border-color:var(--input);background:color-mix(in oklab,var(--input) 30%,transparent)}
.alert{display:grid;gap:.125rem;width:100%;padding:.75rem 1rem;border:1px solid var(--border);border-radius:calc(var(--radius)*1.8);background:var(--card);color:var(--card-foreground);text-align:start}
.alert.warning{border-color:color-mix(in oklab,var(--warning) 40%,transparent);background:color-mix(in oklab,var(--warning) 5%,var(--card))}
.list{list-style:none;margin:0;padding:0}
.list>li{display:flex;align-items:center;justify-content:space-between;gap:.75rem;padding:.75rem 1rem;border-top:1px solid var(--border)}
.list:first-child>li:first-child{border-top:0}
.row{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap}
.stack{display:flex;flex-direction:column;gap:.25rem;min-width:0}
.muted{color:var(--muted-foreground)}
.small{font-size:.75rem;line-height:1rem}
.mono,.copy .input{font-family:var(--font-mono);font-size:.75rem;overflow-wrap:anywhere}
.copy{display:flex;gap:.5rem}
.empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.5rem;width:100%;padding:3rem 1.5rem;text-align:center;text-wrap:balance}
.empty::before{content:"";flex-shrink:0;width:4rem;height:4rem;margin-bottom:1.5rem;border-radius:calc(var(--radius)*1.8);background:var(--tile) var(--empty-icon) center/1.75rem no-repeat;box-shadow:var(--tile-shadow)}
.empty{--empty-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23e3f631' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12z'/%3E%3Cpath d='M4 13h3l3 3h4l3 -3h3'/%3E%3C/svg%3E")}
.empty[data-icon=star]{--empty-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23e3f631' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873z'/%3E%3C/svg%3E")}
.empty[data-icon=message]{--empty-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23e3f631' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 20l1.3 -3.9c-2.324 -3.437 -1.426 -7.872 2.1 -10.374c3.526 -2.501 8.59 -2.296 11.845 .48c3.255 2.777 3.695 7.266 1.029 10.501c-2.666 3.235 -7.615 4.215 -11.574 2.293l-4.7 1'/%3E%3C/svg%3E")}
.empty[data-icon=truck]{--empty-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23e3f631' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 17m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0'/%3E%3Cpath d='M17 17m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0'/%3E%3Cpath d='M5 17h-2v-11a1 1 0 0 1 1 -1h9v12m-4 0h6m4 0h2v-6h-8m0 -5h5l3 5'/%3E%3C/svg%3E")}
.empty[data-icon=package]{--empty-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23e3f631' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5'/%3E%3Cpath d='M12 12l8 -4.5'/%3E%3Cpath d='M12 12l0 9'/%3E%3Cpath d='M12 12l-8 -4.5'/%3E%3Cpath d='M16 5.25l-8 4.5'/%3E%3C/svg%3E")}
.empty[data-icon=receipt]{--empty-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23e3f631' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 14l6 -6'/%3E%3Cpath d='M9.5 8.5m-.5 0a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0'/%3E%3Cpath d='M14.5 13.5m-.5 0a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0'/%3E%3Cpath d='M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16l-3 -2l-2 2l-2 -2l-2 2l-2 -2l-3 2'/%3E%3C/svg%3E")}
.empty[role=alert]{--tile:var(--card);--tile-shadow:inset 0 1px 0 rgb(255 255 255/.8),inset 0 0 0 1px rgb(0 0 0/.05),0 8px 24px -10px rgb(0 0 0/.25),0 0 2.5rem 1.25rem color-mix(in oklab,var(--destructive) 15%,transparent);--empty-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23b42318' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 9v4'/%3E%3Cpath d='M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z'/%3E%3Cpath d='M12 16h.01'/%3E%3C/svg%3E")}
:root[data-theme=dark] .empty[role=alert]{--tile-shadow:inset 0 1px 0 rgb(255 255 255/.12),inset 0 0 0 1px rgb(255 255 255/.05),0 8px 24px -10px rgb(0 0 0/.6),0 0 2.5rem 1.25rem color-mix(in oklab,var(--destructive) 15%,transparent);--empty-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23f97066' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 9v4'/%3E%3Cpath d='M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z'/%3E%3Cpath d='M12 16h.01'/%3E%3C/svg%3E")}
.empty strong{max-width:28rem;font-size:1.125rem;line-height:1.75rem;font-weight:700;letter-spacing:-.025em;color:var(--foreground)}
.empty span,.empty p{max-width:28rem;font-family:var(--font-body);line-height:1.625;color:var(--muted-foreground)}
.empty .btn{margin-top:.75rem}
.skeleton{height:1rem;border-radius:var(--radius);background:var(--muted);animation:pulse 2s cubic-bezier(.4,0,.6,1) infinite}
@keyframes pulse{50%{opacity:.5}}
.bar{position:fixed;inset-inline:.5rem;top:1rem;z-index:50;display:flex;justify-content:center;pointer-events:none}
.bar>div{pointer-events:auto;display:flex;align-items:center;gap:.5rem;width:100%;max-width:24rem;height:2.5rem;padding-inline:.75rem .375rem;border-radius:calc(var(--radius)*1.4);background:var(--shell);color:var(--shell-foreground);box-shadow:0 0 0 1px rgb(255 255 255/.1),0 10px 15px -3px rgb(0 0 0/.1),0 4px 6px -4px rgb(0 0 0/.1);animation:bar-in .15s ease-out}
@keyframes bar-in{from{opacity:0;transform:translateY(-.5rem)}}
.bar svg{width:1.25rem;height:1.25rem;flex-shrink:0;color:var(--highlight)}
.bar-label{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.bar .btn.ghost{color:var(--shell-foreground)}
.bar .btn.ghost:hover{background:rgb(255 255 255/.1)}
.bar .btn:not(.ghost){--primary:var(--highlight);--primary-foreground:var(--highlight-foreground)}
@media (prefers-reduced-motion:reduce){.skeleton,.bar>div{animation:none}}
`;
