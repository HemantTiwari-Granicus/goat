async () => {
  const resources = performance.getEntriesByType('resource').map(r => r.name);
  const reactUrl = resources.find(u => /\/deps\/react\.js/.test(u));
  const base = reactUrl.slice(0, reactUrl.lastIndexOf('/') + 1);
  const React = (await import(reactUrl)).default;
  const client = await import(base + 'react-dom_client.js');
  const {createRoot} = client.default ?? client;
  const moduleUrl = resources.find(u => /\/components\/Drawers\/Drawers\.js/.test(u));
  const Drawers = (await import(moduleUrl)).default;
  const h = React.createElement;
  window.__drawerControlRoot?.unmount();
  document.getElementById('drawer-controls')?.remove();
  const host = document.createElement('div'); host.id = 'drawer-controls'; document.body.append(host);
  const root = createRoot(host); window.__drawerControlRoot = root;
  function Controls() {
    const [drawers,setDrawers] = React.useState([]);
    const [mode,setMode] = React.useState('heading');
    const [tick,setTick] = React.useState(0);
    window.__drawerControls = { mode: value => setMode(value), close: () => setDrawers([]), update: () => setTick(v=>v+1), unmount: () => root.unmount() };
    const body = () => {
      switch(mode) {
        case 'heading': return h('div',null,h('h1',{'data-control':'heading'},'Control heading'),h('input',{'data-control':'input','aria-label':'Input'}));
        case 'control': return h('button',{'data-control':'button'},'First control');
        case 'empty': return null;
        case 'hidden-heading': return h('div',null,h('div',{style:{display:'none'}},h('h1',null,'Hidden title')),h('button',{'data-control':'button'},'Visible control'));
        case 'disabled-fieldset': return h('div',null,h('fieldset',{disabled:true},h('input',{'aria-label':'Disabled by fieldset'})),h('button',{'data-control':'button'},'Enabled control'));
        case 'disabled-tabindex': return h('div',null,h('button',{disabled:true,tabIndex:0},'Disabled control'),h('button',{'data-control':'button'},'Enabled control'));
        case 'negative-tabindex': return h('div',null,h('span',{tabIndex:-2},'Not a tab stop'),h('button',{'data-control':'button'},'Enabled control'));
        case 'deliberate-autofocus': return h('div',null,h('h1',null,'Heading'),h('input',{autoFocus:true,'data-control':'input','aria-label':'Autofocused input'}));
        case 'async': return tick ? h('h1',{'data-control':'heading'},'Later content') : null;
      }
    };
    return h(React.Fragment,null,h('button',{id:'control-open',onClick:()=>setDrawers([{}])},'Open control drawer'),h(Drawers,{drawers},body));
  }
  root.render(h(Controls));
  await new Promise(r=>setTimeout(r,150));
  return {moduleUrl,reactUrl,ready:!!window.__drawerControls};
}
