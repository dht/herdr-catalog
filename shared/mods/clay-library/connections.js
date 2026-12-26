import {div, svg} from "gpui-kit";
import {h_flex, v_flex} from "gpui-base";
import {appHome, checking, exec, run, spaces} from "herdr";
import {setupAction} from "./setup.js";

/** @typedef {Record<string, `#${string}`>} Palette */
/** @typedef {import("gpui-kit").AsyncContext} Async */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {{id:string,name:string,status:string,oauth?:boolean,server?:string}} Service */
/** @typedef {{id:string,available:boolean,services:Service[]}} Provider */

const providers = [
  {id:"codex", name:"Codex"}, {id:"omp", name:"Oh My Pi"}, {id:"claude", name:"Claude CLI"}
];
// Keep columns fixed even if a client has no entry for a particular server.
const services = [
  {id:"whatsapp",name:"WhatsApp",icon:"📱"}, {id:"google-calendar",name:"Google Calendar",icon:"📅"},
  {id:"gmail",name:"Gmail",icon:"✉️"}, {id:"slack",name:"Slack",icon:"💬"}, {id:"atlassian",name:"Atlassian",icon:"🔷"}
];
/** @type {Record<string,string>} */
const states = {connected:"Connected", needs_auth:"Sign in", missing:"Not set up", configured:"Configured · unverified", unknown:"Unverified"};
const prefix = "clay.connections.v1.";
const base = "mods/clay-library/";

/** @param {string} workspace */
function preference(workspace) {
  try {
    const saved = JSON.parse(localStorage.getItem(prefix + workspace) || "null");
    const enabled = providers.filter(p=>Array.isArray(saved?.enabled) && saved.enabled.includes(p.id)).map(p=>p.id);
    if (enabled.length) return {enabled};
  } catch { /* New workspace or interrupted preference write. */ }
  return {enabled:["codex","omp"]};
}

/** @param {Palette} t @param {string} id @param {string} label */
function button(t,id,label) {
  return h_flex().id("mcp-" + id).role("button").accessibility_label(label).tooltip(label)
    .cursor_pointer().items_center().justify_center().rounded(6).text_color(t.muted)
    .hover(s=>s.bg(t.hover).text_color(t.foreground));
}

export class Connections {
  /** @type {Provider[]} */
  rows = [];
  /** @type {ReturnType<typeof preference>} */
  prefs = preference("");
  workspace = "";
  settings = false;
  loading = false;
  hint = "";
  note = "";

  verifiedAt = 0;

  /** @param {Async} cx */
  init(cx) {
    if (checking()) return;
    this.refresh(cx, false);
    // An optimistic badge must never survive indefinitely after sign-out.
    cx.timer.every(30000, ctx=>{
      if (this.verifiedAt && Date.now()-this.verifiedAt>=300000) this.refresh(ctx,false);
    });
  }

  /** @param {Async} cx @param {boolean} verify */
  refresh(cx, verify) {
    if (this.loading || checking()) return;
    this.loading=true;
    this.note=this.hint="";

    const selected = this.prefs.enabled.join(",");
    cx.spawn(async ctx=>{
      try {
        const args = ["-I","-B",appHome()+"/"+base+"connections.py"];
        if (verify) args.push("--verify","--providers",selected);
        const result = await exec("/usr/bin/python3", args, {timeout:16000});

        if (result.code !== 0) throw Error();
        const data = JSON.parse(result.stdout);
        if (!Array.isArray(data.providers)) throw Error();
        /** @type {Provider[]} */
        const rows = data.providers.filter((/** @type {Provider} */ p)=>providers.some(item=>item.id===p?.id)
          && typeof p.available==="boolean" && Array.isArray(p.services));
        if (!rows.length) throw Error();
        for (const p of rows) {
          p.services = p.services.filter(s=>s && services.some(item=>item.id===s.id) && Object.hasOwn(states,s.status)
            && typeof s.name==="string" && s.name.length<=40).slice(0,5);
        }
        // A manual check returns only the chosen providers. Keep local inventory
        // for other workspaces, clearing their previous verification claims.
        if (verify) for (const old of this.rows) {
          if (rows.some(p=>p.id===old.id)) continue;
          rows.push({...old,services:old.services.map(s=>s.status==="connected"?{...s,status:"configured"}:s)});
        }
        this.rows=rows;
        this.verifiedAt=verify ? Date.now() : 0;
      } catch {
        this.rows=[]; this.verifiedAt=0;
      } finally {
        this.loading=false; ctx.notify();
      }
    });
    cx.notify();
  }

  /** @param {string} id @param {Context} cx */
  choose(id,cx) {
    const {enabled}=this.prefs;
    if (enabled.includes(id) && enabled.length===1) {
      this.note="Keep at least one provider";
      cx.notify();
      return;
    }
    this.prefs.enabled = enabled.includes(id) ? enabled.filter(p=>p!==id) : [...enabled,id];
    this.note=this.hint="";
    try { localStorage.setItem(prefix+this.workspace,JSON.stringify(this.prefs)); }
    catch { this.note="Session only · could not save settings"; }
    cx.notify();
  }

  /** @param {Palette} t */
  render(t) {
    const space=spaces().find(s=>s.active);
    const panel=v_flex().id("mcp-connections").flex_none().gap(2).pt(7).border_t(1).border_color(t.border);
    if (!space || space.machine) return panel.child(div().text_color(t.muted).child("Connections require a local space"));
    if (this.workspace!==space.id) {
      this.workspace=space.id;
      this.prefs=preference(space.id);
      this.settings=false;
      this.hint=this.note="";
    }
    const visible=providers.filter(p=>this.prefs.enabled.includes(p.id));
    const verified=visible.reduce((n,p)=>{
      const client=this.rows.find(row=>row.id===p.id);
      return n+(client?.available?client.services.filter(s=>s.status==="connected").length:0);
    },0);
    if (this.settings) {
      const choices=h_flex().gap(4).h(26).flex_none();
      for (const p of providers) {
        const enabled=this.prefs.enabled.includes(p.id);
        choices.child(button(t,"provider-"+p.id,p.name).aria_selected(enabled).h(26).flex_1().min_w(0)
          .bg(enabled?t.selected:t.surface).text_color(enabled?t.foreground:t.muted).text_size(11)
          .on_click((_e,cx)=>this.choose(p.id,cx)).child((enabled?"✓ ":"")+p.name));
      }
      panel.child(choices).child(div().text_size(11).whitespace_normal().text_color(t.muted)
        .child("Choose providers for this space. Credentials stay with each client."));
    } else {
      const header=h_flex().id("mcp-columns").role("row").h(23).gap(4).items_center().flex_none()
        .child(div().w(28).flex_none());
      for (const service of services) {
        header.child(h_flex().id("mcp-column-"+service.id).role("column_header")
          .accessibility_label(service.name).tooltip(service.name)
          .flex_1().min_w(0).h(23).items_center().justify_center().text_size(15).child(service.icon));
      }
      panel.child(header);
      for (const provider of visible) panel.child(this.providerRow(t,provider));
    }
    const info=this.settings?space.name:this.loading?"Checking connections…":
      !this.rows.length?"Status unavailable · refresh to retry":
      this.verifiedAt?verified+" of "+visible.length*services.length+" verified":"Refresh to verify access";
    const message=this.hint || this.note || info;
    const footer=h_flex().gap(4).h(24).items_center().flex_none()
      .child(div().flex_1().min_w(0).text_size(11).text_color(t.muted).truncate().tooltip(message).child(message));
    if (!this.settings) footer.child(button(t,"verify","Check selected providers · contacts Google integrations and WhatsApp when configured")
      .size(24).flex_none().on_click((_e,cx)=>this.refresh(cx,true))
      .child(svg(base+"refresh.svg").size(15).when(this.loading,icon=>icon.spin(900))));
    footer.child(button(t,"settings",this.settings?"Finish provider selection":"Choose providers for this workspace")
      .aria_selected(this.settings).size(24).flex_none().on_click((_e,cx)=>{
        this.settings=!this.settings; this.hint=this.note=""; cx.notify();
      }).child(this.settings?"✓":svg(base+"settings.svg").size(16)));
    return panel.child(footer);
  }

  /** @param {Palette} t @param {{id:string,name:string}} provider */
  providerRow(t,provider) {
    const client=this.rows.find(p=>p.id===provider.id);
    const name=provider.name;
    const subtitle=!client?"Status unavailable":client.available?"":"CLI unavailable";
    const label=subtitle?name+" · "+subtitle:name;
    const icon=provider.id==="codex"?base+"codex.svg":"icons/"+provider.id+".svg";
    const row=h_flex().id("mcp-row-"+provider.id).role("row").h(24).gap(4).flex_none().items_center()
      .child(h_flex().id("mcp-client-"+provider.id).role("row_header").w(28).h(24).flex_none().items_center().justify_center()
        .accessibility_label(label).tooltip(label)
        .child(svg(icon).size(19).text_color(client?.available?t.foreground:t.muted)));
    for (const service of services) {
      const id="service-"+provider.id+"-"+service.id;
      const entry=client?.services.find(s=>s.id===service.id);
      const s=entry?{...entry,name:service.name}:{...service,status:"missing"};
      const connected=client?.available && s.status==="connected";
      const status=name+" · "+s.name+" · "+(subtitle || states[s.status]);
      const action=client?setupAction(provider.id,s,client.available):null;
      const tip=connected || !action?status:[status,action.label,action.hint].filter(Boolean).join("\n");
      const cell=action?button(t,id,tip):h_flex().id("mcp-"+id).role("cell").accessibility_label(tip).items_center().justify_center().tooltip(tip);
      if(action)cell.on_hover((hover,cx)=>{this.hint=hover?status:"";cx.notify();})
        .on_click((_event,cx)=>{
          if(connected){this.note=status;cx.notify();return;}
          if(action.url) cx.open_url(action.url);
          else if(action.argv) run("tab.new",{name:"Connect "+s.name,argv:action.argv});
          else if(action.copy) cx.write_to_clipboard(action.copy);
          this.note=name+" · "+(action.copy?"Copied "+action.copy:action.hint || action.label);
          cx.notify();
        });
      const color=!client?.available ? t.border : connected ? t.done : s.status==="needs_auth" ? t.blocked
        : s.status==="configured" ? t.working : s.status==="unknown" ? t.muted : t.border;
      row.child(cell.h(24).flex_1().min_w(0).child(div().size(9).rounded(2).bg(color)));
    }
    return row;
  }
}
