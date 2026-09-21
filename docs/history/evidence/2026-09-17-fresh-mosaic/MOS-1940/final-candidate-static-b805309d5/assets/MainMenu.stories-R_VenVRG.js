import{j as s}from"./jsx-runtime-D_zvdyIk.js";import{H as A}from"./Home-BZetNL79.js";import{c as S}from"./createSvgIcon-h9rIBQiG.js";import{s as ne,C as ae,t as B,S as ie,D as oe,u as se,I as le}from"./scrollbarStyles-CGaHXwxY.js";import{H as re}from"./Help-BcORB-TR.js";import{M as ce}from"./MosaicContext-DJPbhtc9.js";import{r as m,R as t}from"./index-wekxHvEx.js";import{u as me}from"./useMosaicSettings-M5P3nAy8.js";import{c as l}from"./styled-components.browser.esm-DDzsJbQW.js";import{t as a}from"./sizes-BeWafy6f.js";import{S as ue}from"./Settings-pl1mUW38.js";import{C as W}from"./Close-C8qa5nrL.js";import{C as de,R as K}from"./StyledPopperPaper-eorsSgGN.js";import"./TooltipIcon-CPXCaul4.js";import{B as pe}from"./Button-DIVFsLMo.js";import{E as he,a as ge}from"./stable-BFc8HSVh.js";import{u as fe,T as ve}from"./useTooltip-B7zXsQMX.js";import{C as be}from"./ChevronLeft-DQPkTHY5.js";import{t as V}from"./testIds-B6Pox1zA.js";import{F as ye}from"./Popover-BqC9NAU7.js";const xe=S(s.jsx("path",{d:"M22 11V3h-7v3H9V3H2v8h7V8h2v10h4v3h7v-8h-7v3h-2V8h2v3z"})),Me=S(s.jsx("path",{d:"M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7s2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11"})),$e=S(s.jsx("path",{d:"M3 18h18v-2H3zm0-5h18v-2H3zm0-7v2h18V6z"})),Ee=S(s.jsx("path",{d:"M4 8h4V4H4zm6 12h4v-4h-4zm-6 0h4v-4H4zm0-6h4v-4H4zm6 0h4v-4h-4zm6-10v4h4V4zm-6 4h4V4h-4zm6 6h4v-4h-4zm0 6h4v-4h-4z"})),we=S(s.jsx("path",{d:"M10.09 15.59 11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2"})),Ie=S(s.jsx("path",{d:"M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7M2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2m4.31-.78 3.15 3.15.02-.16c0-1.66-1.34-3-3-3z"})),Se=l.nav(({$collapsed:e,$hidden:n,$zIndex:i})=>`
	--collapse-duration: 0.15s;
	--collapse-timing-fn: ease-in-out;
	--collapsed-width: 56px;
	--expanded-width: 200px;

	color: ${a.color.gray[100]};
	height: 100%;
	line-height: ${a.line.tight};
	position: relative;
	display: flex;
	transition-duration: var(--collapse-duration);
	transition-timing-function: var(--collapse-timing-fn);
	transition-property: margin-right;

	${n?"":`
		margin-right: ${e?"var(--collapsed-width)":"var(--expanded-width)"};
	`}

	${i===void 0?"":`
		z-index: ${i};
	`}
`),_e=l.div`
	position: absolute;
	left: 0;
	top: 0;
	height: 100%;
	width: 100vw;
`,ke=l.div`
	display: flex;
	height: 100%;
	max-width: 100vw;

	${({$hidden:e})=>e?"":`
		position: absolute;
	`}
`,Ce=l.div`
	margin-top: auto;
	border-top: 1px solid ${a.color.gray[800]};
`,ze=l.div`
	overflow: hidden;
`,Q=l(de)(({$rootPanel:e,$collapsed:n})=>`
	padding: ${a.spacing(1,0,0)};
	background-color: ${e?a.color.gray[925]:a.color.gray[900]};
	overflow: hidden;
	transition-duration: var(--collapse-duration);
	transition-timing-function: var(--collapse-timing-fn);
	transition-property: width;
	height: 100%;
	flex: none;

	${e?n?`
		width: var(--collapsed-width);
	`:`
		width: var(--expanded-width);
	`:""}
`),L=l(K).attrs({$align:"center"})`
	color: ${a.color.gray[500]};
	padding: ${({$collapsed:e})=>e?a.spacing(0,4):a.spacing(0,3,0,6)};
	font-size: ${a.fontSize.body.lg};
	height: 40px;
	flex: none;
	transition-duration: var(--collapse-duration);
	transition-timing-function: var(--collapse-timing-fn);
	transition-property: padding-left;
`,G=l(pe)`
	&& {
		button {
			padding: ${a.spacing(1)};
			height: ${a.spacing(5)};
			width: ${a.spacing(5)};
			color: ${a.color.gray[100]};

			&:hover {
				background-color: ${a.color.gray[925]};
			}

			&:focus-visible {
				outline-color: ${a.color.gray[100]};
			}
		}

		svg {
			font-size: 16px;
			line-height: 16px;
		}
	}
`,Pe=l(G)`
	margin-left: ${a.spacing(-1)};
	margin-right: ${a.spacing(2)};
`,J=l(G)`
	margin-left: auto;
`,X=l.ul`
	margin: 0;
	padding: 0;
	list-style: none;
	overflow: auto;
`,Z=l(X)`
	${ne}
`,R=l(Z)`
	width: 200px;
`,He=l(Z)`
	min-width: 200px;
`,T=l.div`
	margin-right: ${a.spacing(1)};
	white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
	transition-duration: var(--collapse-duration);
	transition-timing-function: var(--collapse-timing-fn);
	transition-property: opacity;

	${({$invisible:e})=>e?`
		opacity: 0;
	`:""}
`,je=l(K).attrs({as:"li",$justify:"stretch"})``,Ne=l.button(({$isActive:e,$rootPanel:n,$collapsed:i})=>`
	all: unset;
	box-sizing: border-box;
	padding: ${i?a.spacing(0,4):a.spacing(0,3,0,6)};
	display: flex;
	height: 40px;
	align-items: center;
	cursor: pointer;
	width: 100%;
	transition-duration: var(--collapse-duration);
	transition-timing-function: var(--collapse-timing-fn);
	transition-property: padding-left;

	${e?`
		background-color: ${n?a.color.gray[950]:a.color.gray[925]};
		box-shadow: 0 0 20px rgba(0, 0, 0, ${n?"0.25":"0.19"}) inset;
	`:""}

	&:hover {
		background-color: ${n?a.color.gray[950]:a.color.gray[925]};
	}

	&:focus-visible {
		outline: 2px solid ${e?a.color.gold[600]:a.color.white};
		outline-offset: -6px;
	}
`),ee=l.div`
	margin-right: ${a.spacing(2)};
	font-size: ${a.fontSize.icon.md};
	transition-duration: var(--collapse-duration);
	transition-timing-function: var(--collapse-timing-fn);
	transition-property: opacity;

	${({$isActive:e})=>e?`
		color: ${a.color.gold[600]};
	`:""}

	${({$collapsed:e})=>e?`
		width: var(--collapsed-width);
		margin: ${a.spacing(0,-3,0,-4)};
		padding: ${a.spacing("9px",4)};
	`:""}

	${({$isPlaceholder:e,$collapsed:n})=>e?`
		position: absolute;
		opacity: ${n?"1":"0"};
		z-index: 1;
	`:""}
`,qe=l(ae)`
	color: ${a.color.gray[600]};
	margin-left: auto;
	font-size: ${a.fontSize.icon.md};
`,te=m.createContext({push:B("push requires a MainMenuContext provider"),clearStack:B("clearStack requires a MainMenuContext provider"),active:void 0,onNav:B("onNav requires a MainMenuContext provider")}),F=()=>m.useContext(te),Ae=S(s.jsx("path",{d:"M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2"}));function Be({mIcon:e=null,depth:n}){return n>0?{Icon:e,isPlaceholderIcon:!1}:e?{Icon:e,isPlaceholderIcon:!1}:{Icon:Ae,isPlaceholderIcon:!0}}function Le({depth:e=0,itemId:n,...i}){const{anchorProps:o,tooltipProps:p}=fe(),{push:y,clearStack:x,active:g,onNav:f,collapsed:M}=F(),{label:$,mIcon:v,items:b=he,attrs:h=ge,onNav:d}=i,_="href"in h&&h.href!==void 0?h.href:void 0,{Icon:P,isPlaceholderIcon:H}=Be({mIcon:v,depth:e}),k=m.useCallback(w=>{if(b.length){y({index:e,items:b,parent:i,parentId:n});return}if(d===!1)return;const{metaKey:N,ctrlKey:r}=w;_!==void 0&&(r||N)||(w.preventDefault(),typeof d=="function"?d({item:i,event:w}):f({item:i,event:w}),x())},[e,i,n,b,y,d,f,_,x]),E=i.isActive||g&&(g===i.name||g.startsWith(`${i.name}.`));return t.createElement(t.Fragment,null,t.createElement(je,null,t.createElement(Ne,{onClick:k,$rootPanel:!e,$isActive:E,$collapsed:M,...h,"data-main-menu-item-id":n,..._!==void 0?{href:_,as:"a"}:{}},P&&t.createElement(ee,{$isActive:E,$isPlaceholder:H,$collapsed:M,...M?o:{}},t.createElement(P,null)),t.createElement(T,{$invisible:!e&&M},$),b.length>0&&t.createElement(qe,null))),M&&t.createElement(ve,{...p,placement:"right"},$))}function Te({label:e,items:n,mIcon:i=null,depth:o,path:p}){const{collapsed:y}=F();return t.createElement("li",null,t.createElement(L,{$collapsed:y},i&&t.createElement(ee,null,t.createElement(i,null)),t.createElement(T,{$invisible:!o&&y},e)),t.createElement(X,null,t.createElement(j,{items:n,depth:o,path:p})))}function j({items:e,depth:n=0,path:i}){return t.createElement(t.Fragment,null,e.map((o,p)=>o.type==="group"?t.createElement(Te,{key:`${o.name}-${p}`,depth:n,path:`${i}-${p}`,...o}):t.createElement(Le,{key:`${o.name}-${p}`,depth:n,itemId:`${i}-${p}`,...o})))}function Fe({onBack:e,title:n,items:i,depth:o,path:p}){const y=m.useRef(void 0),{clearStack:x,onClose:g,isMobileVariant:f}=F();return t.createElement(ye,{open:!0},t.createElement(ze,{ref:y,tabIndex:-1,"data-testid":V.MAIN_MENU_FLYOUT},t.createElement(ie,{timeout:f?0:void 0,in:!0,direction:"right",container:y.current},t.createElement(Q,null,t.createElement(L,null,e&&t.createElement(Pe,{variant:"text",mIcon:be,size:"small",onClick:e,tooltip:"Back"}),t.createElement(T,{"data-testid":V.MAIN_MENU_FLYOUT_TITLE},n),t.createElement(J,{variant:"text",mIcon:W,size:"small",onClick:f?g:x,tooltip:"Close"})),t.createElement(He,null,t.createElement(j,{items:i,depth:o,path:p}))))))}function D({items:e,active:n,onNav:i,variant:o,onVariantChange:p,zIndex:y,onClose:x}){const[g,f]=m.useState([]),M=m.useRef(null),$=m.useRef(null),v=g[g.length-1],b=o==="icons_only",h=o==="mobile",d=o==="hidden"||h,[_,P]=m.useMemo(()=>{const r=[],c=[];for(const u of e)u.pinned==="bottom"?c.push(u):r.push(u);return o!=="mobile"&&c.push({name:"__mos_menu_display",label:"Menu Display",mIcon:ue,items:[{name:"__mos_menu_display.full",label:"Full",onNav:()=>p("full"),mIcon:we,isActive:o==="full"},{name:"__mos_menu_display.icons_only",label:"Icons Only",onNav:()=>p("icons_only"),mIcon:Ee,isActive:o==="icons_only"},{name:"__mos_menu_display.hidden",label:"Hidden",onNav:()=>p("hidden"),mIcon:Ie,isActive:o==="hidden"}]}),[r,c]},[e,p,o]),H=m.useCallback(({index:r,items:c,parent:u,parentId:C})=>{f(q=>[...q.slice(0,r),{items:c,parent:u,parentId:C}])},[]),k=m.useCallback(()=>{f(r=>{var c,u;return $.current=(u=(c=r[r.length-1])===null||c===void 0?void 0:c.parentId)!==null&&u!==void 0?u:null,r.slice(0,r.length-1)})},[]),E=m.useCallback(()=>f([]),[]),w=m.useCallback(()=>{f(r=>{var c,u;return $.current=(u=(c=r[0])===null||c===void 0?void 0:c.parentId)!==null&&u!==void 0?u:null,[]})},[]);m.useEffect(()=>{var r,c;const u=$.current;if(!u)return;const C=Array.from((c=(r=M.current)===null||r===void 0?void 0:r.querySelectorAll("[data-main-menu-item-id]"))!==null&&c!==void 0?c:[]).find(q=>q.dataset.mainMenuItemId===u);C==null||C.focus(),$.current=null},[g]),m.useEffect(()=>{const r=({key:c,repeat:u})=>{if(!(c!=="Escape"||u)){if(!h&&g.length>1){k();return}if(h){E();return}w()}};return window.document.addEventListener("keydown",r),()=>window.document.removeEventListener("keydown",r)},[E,w,h,k,g.length]);const N=m.useMemo(()=>({push:H,clearStack:E,active:n,onNav:i,collapsed:b,hidden:d,isMobileVariant:h,onClose:x}),[H,E,n,i,b,d,h,x]);return t.createElement(te.Provider,{value:N},t.createElement(Se,{ref:M,$collapsed:b,$hidden:d,$zIndex:y},v&&!d&&t.createElement(_e,{onClick:E}),t.createElement(ke,{$hidden:d},(!h||!v)&&t.createElement(Q,{$rootPanel:!0,$collapsed:b},d&&t.createElement(L,null,t.createElement(J,{variant:"text",mIcon:W,size:"small",onClick:x,tooltip:"Close"})),t.createElement(R,null,t.createElement(j,{items:_,path:"top"})),t.createElement(Ce,null,t.createElement(R,null,t.createElement(j,{items:P,path:"bottom"})))),v&&t.createElement(Fe,{items:v.items,title:v.parent.label,depth:g.length,path:v.parentId,onBack:h?E:g.length>1?k:void 0}))))}const Ve={anchor:"left",variant:"temporary",ModalProps:{disableEnforceFocus:!0},PaperProps:{style:{backgroundColor:"transparent",borderRight:"0px",boxShadow:"none",zIndex:"auto"}}};function Re(e){const{variant:n,zIndex:i}=e,o=m.useMemo(()=>({zIndex:i}),[i]);return n==="hidden"||n==="mobile"?t.createElement(oe,{...Ve,open:e.open,onClose:e.onClose,style:o},t.createElement(D,{...e})):t.createElement(D,{...e})}const De=`Lorem ipsum odor amet, consectetuer adipiscing elit. Pellentesque placerat praesent dignissim iaculis eget fusce. Aliquet praesent quis purus id iaculis est himenaeos. Eu mi luctus pellentesque id magnis natoque placerat. Aenean erat semper dolor, luctus libero tellus convallis. Parturient eros nisi feugiat malesuada augue hendrerit nulla.

Venenatis pharetra taciti aptent pretium et. Habitasse id egestas platea eu; himenaeos ex nec gravida. Suspendisse habitasse eget varius neque; taciti sociosqu sem auctor. Arcu justo odio proin cursus tempus sem. Ac viverra inceptos lacinia congue lectus. Iaculis litora tempor eget non quam euismod nascetur.

Fringilla ultrices erat convallis lobortis augue ullamcorper amet. Ac lobortis taciti facilisis proin duis tortor elit. Taciti viverra nostra hac dapibus himenaeos ac. Etiam faucibus tortor praesent sollicitudin penatibus vulputate ipsum nullam. Suscipit nostra penatibus venenatis pulvinar ac. Erat massa commodo elit nulla tellus lectus sollicitudin. Cubilia fames potenti lacus posuere; tortor fusce! Sagittis pellentesque at class pulvinar vivamus; justo hac habitant.

Diam vitae consequat est nullam vitae proin rutrum porta. Per cubilia ante tempor; sollicitudin aenean platea neque purus. Suspendisse hendrerit ultricies finibus magnis lacinia natoque fames. Conubia neque felis torquent iaculis diam eros. Massa sit imperdiet dictum, cubilia orci adipiscing. Quisque quam commodo elementum, proin duis sit?

Interdum ante cursus iaculis amet dui cubilia; arcu est. Vel vivamus potenti dui vivamus nulla egestas rhoncus amet neque. Commodo ex dapibus a; odio conubia quisque magnis. Ornare massa quam volutpat euismod convallis commodo netus rhoncus. Mus magnis praesent sem integer vivamus maecenas donec. Ultricies dui vivamus viverra pretium eros parturient parturient non. Torquent neque in sociosqu adipiscing, vitae montes. Lacinia metus laoreet ante nunc orci.`,Oe=l.div`
	flex: 0 0 auto;
	background: ${a.color.black};
	color: white;
	padding: 6px 16px;
	display: flex;
	align-items: center;
	min-height: 40px;
	box-sizing: border-box;

	& > .menuButton {
		margin-right: 12px;
		cursor: pointer;
		display: flex;
		align-items: center;
	}
	& > .logo {
		max-height: 20px;
	}
`,Ue=function(e){const i=Math.max(window.innerHeight,window.innerWidth)<1024?"mobile":e.variant;return s.jsxs(Oe,{children:[["hidden","mobile"].includes(i)&&s.jsx("span",{title:"Open Navigation",className:"menuButton",children:s.jsx($e,{onClick:e.openNav})}),s.jsx("img",{src:"https://auth.simpleviewinc.com/static_shared/simpleview_reverse.png",className:"logo"})]})},Ye=l.div`
	height: 100%;
	display: flex;
	flex-direction: column;

	& > .main {
		flex: 1 1 0;
		overflow: hidden;
		display: flex;
	}

	& > .main > .left {
		flex: 0 0 auto;
		overflow-y: auto;
	}

	& > .main > .content {
		padding: ${({$onlyContent:e})=>e?"0px":"16px"};
		flex: 1 1 0;
		overflow-y: auto;
	}

	& h1 {
		margin-top: 0px;
	}
`,We="sv-mosaic-left-nav-variant",Ke=()=>{},Qe=function(e){var b,h;const[n,i]=m.useState({open:!1,collapsed:!1,variant:localStorage.getItem(We)??"full",label:((b=e.items[0])==null?void 0:b.label)||"home",name:((h=e.items[0])==null?void 0:h.name)||"Home"}),o=Number(e.mobileBreakpoint),x=se(`(min-width: ${o!==o?1024:o}px)`,{defaultMatches:!0})?n.variant:"mobile",g=function(){i({...n,open:!0})},f=function(){i({...n,open:!1})},M=function({item:d}){i({...n,open:!1,label:d.label,name:d.name})},$=function(d){localStorage.setItem("sv-mosaic-left-nav-variant",d),i({...n,variant:d,open:!1})},v=m.useRef(null);return m.useEffect(()=>{v.current&&v.current.scrollTo(0,0)},[n.label,n.name]),s.jsxs(Ye,{onClick:Ke,$onlyContent:e.onlyContent,children:[s.jsx(Ue,{variant:x,openNav:g}),s.jsxs("div",{className:"main",children:[s.jsx(Re,{active:n.name,open:n.open,items:e.items,variant:x,onClose:f,onNav:M,onVariantChange:$,zIndex:1101}),s.jsxs("div",{className:"content",ref:v,children:[!e.onlyContent&&s.jsxs(s.Fragment,{children:[s.jsx("h1",{children:n.label}),s.jsx("h2",{children:n.name})]}),e.children?e.children:De]})]})]})},Ge={title:"Components/MainMenu"},z=e=>[{name:`sitemap.${e}.main`,label:"Main Navigation"},{name:`sitemap.${e}.secondary`,label:"Secondary Navigation"},{name:`sitemap.${e}.footer`,label:"Footer Navigation"},{name:`sitemap.${e}.landing`,label:"Landing Pages"},{name:`sitemap.${e}.system`,label:"System"},{name:`sitemap.${e}.microsites`,label:"Microsites"}],Je=[{name:"home",label:"Home",mIcon:A},{name:"sitemap",label:"Sitemap",mIcon:xe,items:[{name:"sitemap.primary",label:"Primary",items:z("primary")},{name:"sitemap.dutch",label:"Dutch",items:z("dutch")},{name:"sitemap.french",label:"French",items:z("french")},{name:"sitemap.spanish",label:"Spanish",items:z("spanish")},{name:"sitemap.ethiophia",label:"Federal Democratic Republic of Ethiopia",items:z("ethiophia")}]},{mIcon:le,name:"assets",label:"Assets",items:[{name:"assets.documents",label:"Documents"},{name:"assets.external",label:"External Links"},{name:"assets.images",label:"Images"},{name:"assets.videos",label:"Videos"}]},{name:"long.names",label:"Long menu labels that have no business being so long",type:"item",items:[{name:"super.long.name",label:"Lorem ipsum dolor sit amet, consectetur adipiscing elit. Quisque ut sapien nulla. Sed vestibulum magna eu ante tincidunt, sit amet sagittis turpis gravida. Sed et tincidunt diam.",type:"item"}]},{name:"modules",label:"Action Types",type:"group",mIcon:Me,items:[{name:"click_variations.default",label:"Default"},{name:"click_variations.default_with_href",label:"Default with href",attrs:{href:"https://www.google.com/"}},{name:"click_variations.href_only",label:"Href, default prevented",onNav:!1,attrs:{href:"https://www.google.com/"}},{name:"click_variations.href_new_window",label:"Href, new window",onNav:!1,attrs:{href:"https://www.google.com/",target:"_blank"}},{name:"click_variations.custom_handler",label:"Custom Handler",onNav:function(){alert("Custom handler!")}}]},{name:"pinned_bottom",label:"Pinned Bottom",pinned:"bottom",mIcon:re,items:[{name:"pinned_bottom.short",label:"Short"},{name:"pinned_bottom.short_icon",label:"Short Icon",mIcon:A},{name:"pinned_bottom.short_icon_children",label:"Short Icon Children",mIcon:A,items:[{name:"pinned_bottom.short_icon_children.item",label:"Item"}]}]}],I=({mobileBreakpoint:e})=>{const n=me();return s.jsx(ce.Provider,{value:n,children:s.jsx("div",{style:{height:"100vh"},children:s.jsx(Qe,{items:Je,mobileBreakpoint:e})})})};I.args={mobileBreakpoint:1024};I.argTypes={mobileBreakpoint:{name:"Mobile Breakpoint",control:{type:"number"}}};var O,U,Y;I.parameters={...I.parameters,docs:{...(O=I.parameters)==null?void 0:O.docs,source:{originalSource:`({
  mobileBreakpoint
}: typeof Playground.args): ReactElement => {
  const mosaicSettings = useMosaicSettings();
  return <MosaicContext.Provider value={mosaicSettings}>
            <div style={{
      height: "100vh"
    }}>
                <MainMenuNavWrapper items={items} mobileBreakpoint={mobileBreakpoint} />
            </div>
        </MosaicContext.Provider>;
}`,...(Y=(U=I.parameters)==null?void 0:U.docs)==null?void 0:Y.source}}};const Xe=["Playground"],yt=Object.freeze(Object.defineProperty({__proto__:null,Playground:I,__namedExportsOrder:Xe,default:Ge},Symbol.toStringTag,{value:"Module"}));export{yt as s};
