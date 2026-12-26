import {div, svg} from "gpui-kit";
import {h_flex, v_flex} from "gpui-base";
import {appHome, checking, exec, home, run, settings, spaces} from "herdr";
import {setupAction} from "./setup.js";

/** @typedef {Record<string, `#${string}`>} Palette */
/** @typedef {import("gpui-kit").AsyncContext} Async */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {{id:string,name:string,status:string,oauth?:boolean,server?:string}} Service */
/** @typedef {{id:string,available:boolean,services:Service[]}} Provider */
/** @typedef {{revision:number,providers:string[],workspaces:Record<string,{providers:string[]}>}} Preferences */

const providers = [
  {id:"codex", name:"Codex"}, {id:"omp", name:"Oh My Pi"}, {id:"claude", name:"Claude CLI"}
];
// Keep columns fixed even if a client has no entry for a particular server.
const services = [
  {id:"whatsapp",name:"WhatsApp"}, {id:"google-calendar",name:"Google Calendar"},
  {id:"gmail",name:"Gmail"}, {id:"slack",name:"Slack"}, {id:"atlassian",name:"Atlassian"}
];
/** @type {Record<string,string>} */
const states = {connected:"Connected", needs_auth:"Sign in", missing:"Not set up", configured:"Configured · unverified", unknown:"Unverified"};
const rowHeight=28, mark=16, square=14;
const prefix = "clay.connections.v1.";
const base = "mods/clay-library/";

/** @param {string} workspace */
function preference(workspace) {
  try {
    const saved = JSON.parse(localStorage.getItem(prefix + workspace) || "null");
    const enabled = providers.filter(p=>Array.isArray(saved?.enabled) && saved.enabled.includes(p.id)).map(p=>p.id);
    if (enabled.length) return {enabled,stored:true};
  } catch { /* New workspace or interrupted preference write. */ }
  return {enabled:["codex","omp"],stored:false};
}

/** @param {Palette} t @param {string} id @param {string} label */
function button(t,id,label) {
  return h_flex().id("mcp-" + id).role("button").accessibility_label(label).tooltip(label)
    .cursor_pointer().items_center().justify_center().rounded(6).text_color(t.muted)
    .hover(s=>s.bg(t.hover).text_color(t.foreground));
}

/** A column always takes one share of the width, even for an unavailable service.
 * @param {Palette} t @param {ReturnType<typeof h_flex>} [item] */
function column(t,item=h_flex()) {
  return item.flex_1().min_w(0).h_full().items_center().justify_center().border_l(1).border_color(t.border);
}

/** @param {Palette} t @param {ReturnType<typeof h_flex>} row @param {number} count @param {string} [provider] */
function placeholders(t,row,count,provider) {
  for (let i=1;i<=count;i++) {
    const label=(provider?provider+" · ":"")+"Reserved MCP slot "+i+" · No service assigned";
    row.child(column(t).role(provider?"cell":"column_header").accessibility_label(label).tooltip(label)
      .child(div().size(square).rounded(4).border(1).border_dashed().border_color(t.muted).opacity(.5)));
  }
}

export class Connections {
  extraColumns = 2;
  /** @type {Provider[]} */
  rows = [];
  /** @type {ReturnType<typeof preference>} */
  prefs = preference("");
  workspace = "";
  settings = false;
  loading = false;
  note = "";

  verifiedAt = 0;
  node = "";
  syncing = false;
  /** @type {Preferences | undefined} */
  catalog;
  /** @type {Map<string,string[]>} */
  pending = new Map();

  // macOS GUI launches may have neither fnm nor Homebrew on PATH. Probe only
  // with "get", then pin one executable for writes. The profile links the CLI.
  async readCatalog() {
    const candidates=this.node?[this.node]:[home()+"/.local/share/fnm/aliases/default/bin/node",
      home()+"/Library/Application Support/fnm/aliases/default/bin/node","/opt/homebrew/bin/node","/usr/local/bin/node","node"];
    for (const binary of candidates) {
      try {
        const result=await exec(binary,[appHome()+"/clay-data/settings.mjs","get"],{timeout:3000});
        if (result.code!==0) continue;
        const data=JSON.parse(result.stdout);
        if (!Number.isSafeInteger(data.revision) || !Array.isArray(data.providers) || !data.workspaces) continue;
        this.node=binary;
        return /** @type {Preferences} */ (data);
      } catch { /* Try the next local Node installation. */ }
    }
    this.node="";
    throw Error();
  }

  /** @param {string} workspace */
  preferences(workspace) {
    const local=preference(workspace);
    const override=this.catalog?.workspaces[workspace]?.providers;
    const enabled=this.pending.get(workspace) ?? override ?? (local.stored?local.enabled:this.catalog?.providers);
    return enabled?{enabled,stored:local.stored}:local;
  }

  /** @param {Async} cx @param {boolean} [reload] */
  sync(cx,reload=false) {
    const space=spaces().find(s=>s.active);
    if (this.syncing || checking() || !space || space.machine) return;
    this.syncing=true;
    cx.spawn(async ctx=>{
      try {
        if (!this.catalog || (reload && !this.pending.size)) this.catalog=await this.readCatalog();
        const local=preference(space.id);
        if (local.stored && !this.pending.has(space.id)) {
          if (!this.catalog.workspaces[space.id]) this.pending.set(space.id,local.enabled);
          else {
            // A later "inherit" must not revive a preference superseded by SQLite.
            try {localStorage.removeItem(prefix+space.id);} catch { /* SQLite takes precedence. */ }
          }
        }
        // Serialize quick clicks. Each write uses the revision from the previous receipt.
        while (this.pending.size) {
          const entry=this.pending.entries().next();
          if (entry.done || !this.catalog) throw Error();
          const [key,list]=entry.value;
          const result=await exec(this.node,[appHome()+"/clay-data/settings.mjs","workspace",key,
            list.join(","),"--revision",String(this.catalog.revision)],{timeout:3000});
          if (result.code===3) {
            this.catalog=await this.readCatalog();
            this.pending.delete(key);
            this.note="Settings changed elsewhere · choose again";
          } else {
            if (result.code!==0) throw Error();
            this.catalog=JSON.parse(result.stdout);
            if (this.pending.get(key)!==list) continue;
            this.pending.delete(key);
          }
          try {localStorage.removeItem(prefix+key);} catch { /* SQLite takes precedence. */ }
        }
        if (this.workspace) this.prefs=this.preferences(this.workspace);
      } catch {
        this.pending.clear();
        this.catalog=undefined;
        if (!this.note && this.workspace && preference(this.workspace).stored) this.note="Saved in Herdr only";
      } finally {this.syncing=false;ctx.notify();}
    });
  }

  /** @param {Async} cx */
  init(cx) {
    if (checking()) return;
    this.refresh(cx, false);
    this.sync(cx);
    // An optimistic badge must never survive indefinitely after sign-out.
    cx.timer.every(30000, ctx=>{
      this.sync(ctx,true);
      if (this.verifiedAt && Date.now()-this.verifiedAt>=300000) this.refresh(ctx,false);
    });
  }

  /** @param {Async} cx @param {boolean} verify */
  refresh(cx, verify) {
    if (this.loading || checking()) return;
    this.loading=true;
    this.note="";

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
    this.prefs={enabled:enabled.includes(id)?enabled.filter(p=>p!==id):[...enabled,id],stored:true};
    this.note="";
    try { localStorage.setItem(prefix+this.workspace,JSON.stringify({enabled:this.prefs.enabled})); }
    catch { this.note="Session only · could not save settings"; }
    this.pending.set(this.workspace,this.prefs.enabled);
    this.sync(cx);
    cx.notify();
  }

  /** @param {Palette} t */
  render(t) {
    const space=spaces().find(s=>s.active);
    const panel=v_flex().id("mcp-connections").w_full().flex_none().gap(5).pt(6).border_t(1).border_color(t.border)
      .on_size_change(({width},cx)=>{
        // Keep all live columns. Only vacant slots disappear as the sidebar narrows.
        const room=Math.floor((width/(Number(settings().zoom)||1)-2)/34);
        const extra=Math.min(3,Math.max(0,room-services.length-1));
        if (extra!==this.extraColumns) {this.extraColumns=extra;cx.notify();}
      });
    if (!space || space.machine) return panel.child(div().text_color(t.muted).child("Connections require a local space"));
    if (this.workspace!==space.id) {
      this.workspace=space.id;
      this.prefs=this.preferences(space.id);
      this.settings=false;
      this.note="";
    }
    const visible=providers.filter(p=>this.prefs.enabled.includes(p.id));
    const verified=visible.reduce((n,p)=>{
      const client=this.rows.find(row=>row.id===p.id);
      return n+(client?.available?client.services.filter(s=>s.status==="connected").length:0);
    },0);
    const info=this.loading?"Checking connections…":
      !this.rows.length?"Status unavailable · refresh to retry":
      this.verifiedAt?verified+" of "+visible.length*services.length+" verified":"Refresh to verify access";
    const actions=h_flex().id("mcp-actions").gap(3).items_center().flex_none()
      .child(button(t,"verify",info+"\nCheck selected providers · contacts Google integrations and WhatsApp when configured")
        .size(24).flex_none().on_click((_e,cx)=>this.refresh(cx,true))
        .child(svg(base+"refresh.svg").size(mark).when(this.loading,icon=>icon.spin(900))))
      .child(button(t,"settings",this.settings?"Finish provider selection":"Choose providers for this workspace")
        .aria_selected(this.settings).size(24).flex_none().on_click((_e,cx)=>{
          this.settings=!this.settings; this.note=""; cx.notify();
        }).child(this.settings?"✓":svg(base+"settings.svg").size(mark)));
    panel.child(h_flex().id("mcp-header").w_full().h(24).items_center().flex_none()
      .child(div().flex_1().font_semibold().text_size(13).child("MCP")).child(actions));
    if (this.settings) {
      const choices=h_flex().gap(4).h(26).w_full().flex_none();
      for (const p of providers) {
        const enabled=this.prefs.enabled.includes(p.id);
        choices.child(button(t,"provider-"+p.id,p.name).aria_selected(enabled).h(26).flex_1().min_w(0)
          .bg(enabled?t.selected:t.surface).text_color(enabled?t.foreground:t.muted).text_size(11)
          .on_click((_e,cx)=>this.choose(p.id,cx)).child((enabled?"✓ ":"")+p.name));
      }
      panel.child(choices);
    } else {
      const table=v_flex().id("mcp-matrix").role("table").accessibility_label("MCP connections")
        .w_full().flex_none().bg(t.surface).rounded(7).border(1).border_color(t.border).overflow_hidden();
      const header=h_flex().id("mcp-columns").role("row").w_full().h(rowHeight).bg(t.raised).flex_none()
        .child(div().flex_1().min_w(0));
      for (const service of services) {
        header.child(column(t).id("mcp-column-"+service.id).role("column_header")
          .accessibility_label(service.name).tooltip(service.name)
          .child(svg(base+service.id+".svg").size(mark).text_color(t.foreground)));
      }
      placeholders(t,header,this.extraColumns);
      table.child(header);
      for (const provider of visible) table.child(this.providerRow(t,provider));
      panel.child(table);
    }
    if (this.note) panel.child(div().text_size(11).text_color(t.muted).truncate().tooltip(this.note).child(this.note));
    return panel;
  }

  /** @param {Palette} t @param {{id:string,name:string}} provider */
  providerRow(t,provider) {
    const client=this.rows.find(p=>p.id===provider.id);
    const name=provider.name;
    const subtitle=!client?"Status unavailable":client.available?"":"CLI unavailable";
    const label=subtitle?name+" · "+subtitle:name;
    const icon=base+provider.id+".svg";
    const row=h_flex().id("mcp-row-"+provider.id).role("row").w_full().h(rowHeight).flex_none()
      .border_t(1).border_color(t.border)
      .child(h_flex().id("mcp-client-"+provider.id).role("row_header").flex_1().min_w(0).h_full()
        .items_center().justify_center().bg(t.raised)
        .accessibility_label(label).tooltip(label)
        .child(svg(icon).size(mark).text_color(client?.available?t.foreground:t.muted)));
    for (const service of services) {
      const id="service-"+provider.id+"-"+service.id;
      const entry=client?.services.find(s=>s.id===service.id);
      const s=entry?{...entry,name:service.name}:{...service,status:"missing"};
      const connected=client?.available && s.status==="connected";
      const status=name+" · "+s.name+" · "+(subtitle || states[s.status]);
      const action=client?setupAction(provider.id,s,client.available):null;
      const tip=connected || !action?status:[status,action.label,action.hint].filter(Boolean).join("\n");
      const cell=action?button(t,id,tip).rounded(0):h_flex().id("mcp-"+id).role("cell").accessibility_label(tip).tooltip(tip);
      if(action)cell.on_click((_event,cx)=>{
          if(connected){this.note=status;cx.notify();return;}
          if(action.url) cx.open_url(action.url);
          else if(action.argv) run("tab.new",{name:"Connect "+s.name,argv:action.argv});
          else if(action.copy) cx.write_to_clipboard(action.copy);
          this.note=name+" · "+(action.copy?"Copied "+action.copy:action.hint || action.label);
          cx.notify();
        });
      const color=!client?.available ? t.border : connected ? t.done : s.status==="needs_auth" ? t.blocked
        : s.status==="configured" ? t.working : s.status==="unknown" ? t.muted : t.border;
      row.child(column(t,cell).child(div().size(square).rounded(4).bg(color)));
    }
    placeholders(t,row,this.extraColumns,name);
    return row;
  }
}
