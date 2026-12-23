"""Encerrar o chamado na lista do Microsoft Lists quando a pessoa conclui no Track (0.8.12).

Sem TI e sem senha guardada: o Track abre a lista numa janela dele (WebView2), a pessoa entra com a
própria conta uma vez, e a própria página da lista muda o Status do item, com a permissão que a pessoa
já tem. A janela fica escondida e só existe enquanto trabalha.

Desde a 0.8.15 a mesma conexão também LÊ os chamados (pedido `read`, usado por `tickets.py`), sem Excel.

- `ListWeb`: a janela (abre a lista, espera o login, roda o pedido na página).
- `ListWriter`: decide o que falta encerrar ou reabrir (tabela `tickets`) e tenta de novo se falhar.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from datetime import datetime
from urllib.parse import parse_qsl, quote, unquote, urlsplit

from . import errors
from .store import Invalid

log = logging.getLogger("track.listweb")

FAKE = "TRACK_LIST_FAKE"  # testes: http://127.0.0.1:porta no lugar do SharePoint
GRACE_S = 20  # espera antes de encerrar na lista: dá tempo de desfazer
LOOK_S = 5  # de quanto em quanto tempo olha se há algo para mandar (só o banco, nada de rede)
RETRY_S = (60, 300, 1800)  # falhou: espera cada vez mais
LOAD_S = 45  # a lista abriu sem pedir login até aqui
LOGIN_S = 600  # tempo para a pessoa entrar na conta
JOB_S = 60
LIGHT_S = 15  # a página leve (só para estar no endereço da lista) abre rápido ou não serve
LIGHT = "/_layouts/15/images/blank.gif"  # no lugar da página da lista, que é pesada
NOTE_TRIES = 2  # comentário recusado: repete, depois avisa e para
TRIES = 3  # a página trocou ou a rede piscou no meio do pedido


class NeedLogin(Exception):
    pass


def place(link: str) -> dict:
    """{base, host, site, path} a partir do endereço do chamado. Só SharePoint: a pasta é de todos."""
    url = urlsplit(str(link or ""))
    fake = os.environ.get(FAKE, "")
    safe = url.scheme == "https" and (url.hostname or "").endswith(".sharepoint.com")
    if not safe and not (fake and link.startswith(fake + "/")):
        return {}
    folder = url.path.rsplit("/", 1)[0]  # /site/Lists/Nome
    cut = folder.lower().rfind("/lists/")
    if cut < 0:
        return {}
    return {
        "base": f"{url.scheme}://{url.netloc}{folder}",
        "host": url.netloc.lower(),
        "site": f"{url.scheme}://{url.netloc}{folder[:cut]}",
        "path": unquote(folder),
    }


def pasted(text: str) -> str:
    """O que a pessoa copiou do navegador -> endereço do chamado (o mesmo formato da planilha), ou "".

    Serve o link de qualquer visão da lista ou de um item. O caminho pode vir num parâmetro (`id`,
    `RootFolder`). O link curto de "Compartilhar" (/:l:/) não diz qual é a lista.
    """
    text = str(text or "").strip().strip("<>\"'").strip()
    try:
        url = urlsplit(text)
        ways = [unquote(url.path), *(v for _, v in parse_qsl(url.query) if v.startswith("/"))]
    except ValueError:
        return ""
    for way in ways:
        way = re.sub(r"^/:\w:/r(?=/)", "", way)  # aberta por link compartilhado: /:l:/r/personal/…
        cut = way.lower().find("/lists/")
        name = way[cut + 7 :].split("/")[0].strip() if cut >= 0 else ""
        if name and not name.lower().endswith(".aspx"):
            link = f"{url.scheme}://{url.netloc}{quote(way[: cut + 7] + name)}/DispForm.aspx?ID="
            return link if place(link) else ""
    return ""


# Roda dentro da página da lista. `j.op` = check | close | reopen | note (comentário) | read (este não muda nada)
JOB = r"""
async (j) => {
  let step = "página"; // onde parou: vai no "Copiar erro"
  const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const CLOSED = ["conclu", "fechad", "encerrad", "resolvid", "closed", "done", "completed", "cancelad"];
  const shut = (v) => CLOSED.some((c) => plain(v).startsWith(c));
  const J = "application/json;odata=nometadata", at = "@l='" + encodeURIComponent(j.path.replace(/'/g, "''")) + "'";
  const call = async (path, opt = {}) => {
    const url = j.site + path + (path.includes("?") ? "&" : "?") + (path.includes("(@l)") ? at : "");
    const r = await fetch(url, { credentials: "same-origin", ...opt, headers: { Accept: J, ...(opt.headers || {}) } });
    if (!r.ok) throw { http: r.status, text: (await r.text().catch(() => "")).slice(0, 300) };
    if (r.status === 204 || opt.quiet) return null; // quiet: a resposta não interessa
    if (!(r.headers.get("content-type") || "").includes("json")) throw { http: 401, text: "página no lugar dos dados" }; // login vencido
    return r.json();
  };
  // os chamados com os campos que o Track usa (j.columns: título da coluna -> campo), como texto
  const read = async (j, fields, call, list, plain) => {
    step = "resumo";
    const info = await call(list + "?$select=ItemCount,LastItemModifiedDate,LastItemDeletedDate").catch((e) => { if (e.http === 400) return {}; throw e; });
    const stamp = info.LastItemModifiedDate ? [info.ItemCount, info.LastItemModifiedDate, info.LastItemDeletedDate].join("|") : "";
    if (stamp && stamp === j.stamp) return { ok: true, same: true, stamp };
    step = "colunas dos chamados";
    const cols = [], seen = new Set(["id"]);
    for (const f of [...fields].sort((a, b) => (b.InternalName === "Title") - (a.InternalName === "Title"))) {
      const key = j.columns[plain(f.Title).replace(/\s+/g, " ")], type = f.TypeAsString || "";
      if (!key || seen.has(key) || /^(computed|attachments|counter)$/i.test(type)) continue;
      seen.add(key);
      const name = (f.InternalName.startsWith("_") ? "OData_" : "") + f.InternalName;
      const sub = /^User/.test(type) ? "Title" : /^Lookup/.test(type)
        ? (await call(list + "/fields/getbyinternalnameortitle('" + encodeURIComponent(f.InternalName) + "')")).LookupField || "Title" : "";
      cols.push({ key, name, sub });
    }
    const miss = ["title", "owner", "status"].filter((k) => !seen.has(k));
    if (miss.length) return { err: "field", step, text: "faltam colunas: " + miss.join(", ") };
    const text = (v, sub) => {
      if (v === null || v === undefined) return "";
      if (Array.isArray(v)) return v.map((x) => text(x, sub)).filter(Boolean).join("; ");
      if (typeof v === "boolean") return v ? "Sim" : "Não";
      if (typeof v === "object") return text(sub ? v[sub] : v.Label || v.Title || v.Url, "");
      let s = String(v);
      if (/^\s*<(div|p|span|br|ul|ol|table|font|strong)\b/i.test(s)) // texto com formatação: fica só o texto
        s = new DOMParser().parseFromString(s.replace(/<br\s*\/?>|<\/(p|div|li|tr)>/gi, "$&\n"), "text/html").body.textContent;
      return s.replace(/[\u200b\u00a0]/g, (c) => (c === "\u00a0" ? " " : "")).replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 20000);
    };
    const pick = "$select=" + ["Id", ...cols.map((c) => c.name + (c.sub ? "/" + c.sub : ""))].join(",");
    const more = cols.filter((c) => c.sub).map((c) => c.name).join(",");
    const rows = [], PAGE = 1000;
    step = "chamados";
    for (let last = 0, n = 0; n < 60; n++) { // pelo número, que a lista já tem indexado: vale para lista grande
      const got = (await call(list + "/items?" + pick + (more ? "&$expand=" + more : "") + "&$filter=Id gt " + last + "&$orderby=Id&$top=" + PAGE)).value;
      for (const it of got) {
        const r = { id: it.Id };
        for (const c of cols) r[c.key] = text(it[c.name], c.sub);
        if (shut(r.status)) { delete r.text; delete r.actions; }
        rows.push(r);
      }
      if (got.length < PAGE) return { ok: true, rows, stamp, count: info.ItemCount ?? rows.length };
      last = got[got.length - 1].Id;
    }
    return { err: "field", step, text: "lista grande demais" };
  };
  try {
    const list = "/_api/web/GetList(@l)", item = list + "/items(" + Number(j.id) + ")";
    const same = (t) => !j.title || plain(t).replace(/\s+/g, " ") === plain(j.title).replace(/\s+/g, " ");
    if (j.op === "note") { // comentário do item: nunca mexe em coluna nenhuma
      step = "chamado";
      if (!same((await call(item + "?$select=Id,Title")).Title)) return { err: "other" };
      step = "comentários";
      const box = item + "/Comments";
      const words = (s) => plain(new DOMParser().parseFromString(String(s || "").replace(/</g, "&lt;"), "text/html").body.textContent).replace(/\s+/g, " ");
      // já está lá: a resposta de antes se perdeu no caminho, não repete
      const have = j.note ? ((await call(box + "?$top=100")).value || []).find((c) => words(c.text) === words(j.note)) : null;
      let id = have ? String(have.id) : "";
      const digest = (await call("/_api/contextinfo", { method: "POST" })).FormDigestValue;
      if (j.note && !have) {
        step = "gravação do comentário";
        const post = (body, type) => call(box, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": type, "X-RequestDigest": digest } });
        const got = await post({ text: j.note }, J).catch((e) => { // lista que só aceita o formato antigo
          if (e.http !== 400) throw e;
          return post({ __metadata: { type: "Microsoft.SharePoint.Comments.comment" }, text: j.note }, "application/json;odata=verbose");
        });
        id = String(got.id ?? got.Id ?? "");
      }
      if (j.old && j.old !== id) { // editou ou apagou no Track: sai o anterior, que foi o Track que pôs
        step = "troca do comentário";
        await call(box + "(" + Number(j.old) + ")", { method: "POST", quiet: true, headers: { "X-RequestDigest": digest, "X-HTTP-Method": "DELETE", "IF-MATCH": "*" } })
          .catch((e) => { if (!j.note && e.http !== 404) throw e; });
      }
      return { ok: true, id };
    }
    step = "colunas";
    const fields = (await call(list + "/fields?$select=Title,InternalName,TypeAsString,Choices&$filter=Hidden eq false")).value;
    const f = fields.find((x) => plain(x.Title) === "status" && x.TypeAsString === "Choice");
    const cols = () => fields.filter((x) => /choice/i.test(x.TypeAsString) || plain(x.Title).includes("status")).map((x) => x.Title + " (" + x.TypeAsString + ")").join(", ");
    if (j.op === "read") return await read(j, fields, call, list, plain);
    if (!f) return { err: "field", step, text: "sem coluna Status de escolha; tem: " + (cols() || "nenhuma parecida") };
    const key = (f.InternalName.startsWith("_") ? "OData_" : "") + f.InternalName, choices = f.Choices || [];
    const end = CLOSED.map((c) => choices.find((v) => plain(v).startsWith(c))).find(Boolean);
    if (!end) return { err: "field", step, text: "nenhuma opção de encerrado; tem: " + choices.join(", ") };
    if (j.op === "check") {
      if (j.id) { // endereço colado à mão: o chamado de mesmo número tem de ter o mesmo título
        step = "chamado";
        const one = await call(item + "?$select=Id,Title").catch((e) => { if (e.http === 404) return null; throw e; });
        if (!one || !same(one.Title)) return { err: "other" };
      }
      step = "permissão";
      const p = await call(list + "?$select=EffectiveBasePermissions");
      return { ok: true, can: !!(Number(p.EffectiveBasePermissions.Low) & 4), value: end };
    }
    step = "chamado";
    const old = await call(item + "?$select=Id,Title," + key), was = old[key] || "";
    if (!same(old.Title)) return { err: "other" };
    const want = j.op === "close" ? end : j.was && !shut(j.was) ? j.was : choices.find((v) => !shut(v));
    if (!want) return { err: "field", step, text: "nenhuma opção de aberto" };
    if (shut(was) === (j.op === "close")) return { ok: true, same: true, was };
    step = "autorização";
    const digest = (await call("/_api/contextinfo", { method: "POST" })).FormDigestValue;
    step = "gravação";
    await call(item, { method: "POST", body: JSON.stringify({ [key]: want }),
      headers: { "Content-Type": J, "X-RequestDigest": digest, "X-HTTP-Method": "MERGE", "IF-MATCH": "*" } });
    const now = (await call(item + "?$select=Id," + key))[key] || "";
    return now === want ? { ok: true, was, now } : { err: "kept", step, text: "a lista respondeu certo, mas o status não mudou" };
  } catch (e) { return e && e.http ? { http: e.http, step, text: e.text } : { err: "net", step, text: String(e).slice(0, 200) }; }
}
"""


class ListWeb:
    """A janela da lista. Um trabalho por vez. Tenta antes numa página leve do mesmo site (`_quick`): a
    página da lista só abre para entrar com a conta ou se a leve não resolver (o login venceu)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._win = None  # a página da lista: fecha ao terminar
        self._lite = (
            None  # (janela, site, evento "fechou"): fica aberta em quem lê a cada 2 minutos
        )

    def busy(self) -> bool:
        return self._lock.locked()

    def close(self) -> None:
        self.rest()
        win, self._win = self._win, None
        if win is not None:
            try:
                win.destroy()
            except Exception:
                log.debug("a janela da lista já tinha fechado", exc_info=True)

    def rest(self) -> None:
        """Não vai ler mais por aqui: fecha a página leve."""
        lite, self._lite = self._lite, None
        if lite and not lite[2].is_set():
            try:
                lite[0].destroy()
            except Exception:
                log.debug("a página leve já tinha fechado", exc_info=True)

    @staticmethod
    def _js(win, code: str):
        # run_js: não usa eval (a página do SharePoint pode proibir)
        return win.run_js(code)

    def _at(self, win, host: str) -> str:
        """Endereço em que a janela parou, se já é a lista e não a tela de login ("" = ainda não)."""
        got = str(
            self._js(win, "[location.host, document.readyState, location.pathname].join('|')")
        )
        at, ready, path = (got.split("|", 2) + ["", ""])[:3]
        # o login termina em páginas de passagem no mesmo site, que logo trocam para a lista
        passing = any(p in path.lower() for p in ("/_forms/", "/authenticate.aspx", "/_trust/"))
        return path if at == host and ready == "complete" and not passing else ""

    @staticmethod
    def _open(url: str, show: bool = False):
        import webview

        # focus: sem ele, a janela escondida tirava o cursor de onde a pessoa estava digitando
        win = webview.create_window(
            "Entrar na lista de chamados", url, width=980, height=720, hidden=not show, focus=show,
            text_select=True, background_color="#ffffff",
        )  # fmt: skip
        gone = threading.Event()
        win.events.closed += gone.set
        return win, gone

    def _quick(self, spot: dict, jobs: list[dict]) -> list[dict] | None:
        """Pela página leve. None = não deu (sem login, rede): vale tentar pela página da lista."""
        try:
            if not self._lite or self._lite[1] != spot["site"] or self._lite[2].is_set():
                self.rest()
                win, gone = self._open(spot["site"] + LIGHT)
                self._lite = (win, spot["site"], gone)
                if not win.events.loaded.wait(LIGHT_S):
                    raise OSError("a página leve não abriu")
            win, _, gone = self._lite
            until = time.monotonic() + LIGHT_S
            while not self._at(win, spot["host"]):
                if gone.is_set() or time.monotonic() > until:
                    raise OSError("a página leve parou em outro endereço")
                time.sleep(0.3)
            out = [self._job(win, {**spot, **j}, gone, tries=1) for j in jobs]
        except Exception as exc:
            log.info("lista: página leve não serviu (%s)", exc)
            self.rest()
            return None
        if any(r.get("http") in (401, 403) or r.get("err") == "net" for r in out):
            self.rest()
            return None
        return out

    def run(
        self, spot: dict, jobs: list[dict], show: bool = False, keep: bool = False
    ) -> list[dict]:
        with self._lock:
            if not show:
                out = self._quick(spot, jobs)
                if not keep:
                    self.rest()
                if out is not None:
                    return out
            win, gone = self._open(spot["base"], show)
            self._win = win
            try:
                if not win.events.loaded.wait(LOAD_S):
                    raise OSError("a lista não abriu")
                until = time.monotonic() + (LOGIN_S if show else LOAD_S)
                last = ""
                while True:  # duas olhadas iguais: a página parou de trocar
                    path = self._at(win, spot["host"])
                    if path and path == last:
                        break
                    if gone.is_set() or time.monotonic() > until:
                        raise NeedLogin
                    last = path
                    time.sleep(0.7)
                if show:
                    win.hide()
                return [self._job(win, {**spot, **j}, gone) for j in jobs]
            finally:
                self._win = None
                if not gone.is_set():
                    win.destroy()

    def _job(self, win, job: dict, gone: threading.Event, tries: int = TRIES) -> dict:
        keys = ("op", "site", "path", "id", "was", "title", "stamp", "columns", "note", "old")
        arg = json.dumps({k: job.get(k, "") for k in keys})
        out = {"err": "net", "step": "página", "text": "a lista não respondeu"}
        for _ in range(tries):
            self._js(win, f"window.__trk=null;({JOB})({arg}).then((r)=>{{window.__trk=r}});1")
            until = time.monotonic() + JOB_S
            while time.monotonic() < until and not gone.is_set():
                time.sleep(0.3)
                got = self._js(
                    win, "window.__trk===undefined ? 'left' : JSON.stringify(window.__trk)"
                )
                if got == "left":  # a página trocou no meio e levou o pedido junto: manda de novo
                    out = {"err": "net", "step": "página", "text": "a página trocou no meio"}
                    break
                if got and got != "null":
                    out = json.loads(got) if isinstance(got, str) else got
                    break
            else:
                return out  # esperou tudo: não insiste
            if out.get("err") != "net":  # pedido que não saiu (rede piscou) também vale repetir
                return out
            time.sleep(1.5)
        return out


def detail(r: dict) -> str:
    """O que a lista respondeu, para o "Copiar erro". Sem endereço nem título de chamado."""
    text = str(r.get("text") or "")
    try:
        body = json.loads(text)
        err = body.get("odata.error") or body.get("error") or {}
        text = str((err.get("message") or {}).get("value") or text)
    except (ValueError, AttributeError, TypeError):
        found = re.search(r'"value"\s*:\s*"([^"]+)', text)  # resposta cortada no meio
        text = found[1] if found else text
    text = re.sub(r"https?://\S+|/(?:personal|sites|teams)/[^'\"]*", "…", " ".join(text.split()))
    what = f"HTTP {r['http']}" if r.get("http") else str(r.get("err") or "")
    return " · ".join(x for x in (f"lista, {r.get('step') or '?'}", what, text[:160]) if x)


def problem(r: dict) -> str:
    """Código do erro do que a lista respondeu ("" = deu certo)."""
    if r.get("ok"):
        return "TRK-808" if r.get("can") is False else ""
    if r.get("err") == "other":
        return "TRK-810"
    if r.get("http") == 401:
        return "TRK-807"
    if r.get("http") == 403:
        return "TRK-808"
    return "TRK-809"


class ListWriter:
    """Linha de trás: o que foi concluído (ou reaberto) no Track e a lista ainda não sabe."""

    def __init__(self, tickets, web: ListWeb | None = None) -> None:
        self.tickets, self.store, self.db = tickets, tickets.store, tickets.db
        self.web = web  # só na janela do programa (desktop.py)
        self.state = ""  # "" | busy | ok | login | error
        self.error = ""
        self._fails = 0
        self._next = 0.0
        self._told = ""
        self._noted: tuple = ()
        self._note_bad: dict[int, tuple[int, float]] = {}  # chamado: (falhas, tentar de novo em)
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread or not self.web:
            return

        def loop() -> None:
            while True:
                self._wake.wait(LOOK_S)
                self._wake.clear()
                try:
                    self.round()
                except Exception as exc:  # nunca derruba o programa
                    log.warning("lista: falha", exc_info=True)
                    self._failed("TRK-809", exc)

        self._thread = threading.Thread(target=loop, name="lista", daemon=True)
        self._thread.start()

    # -------------------------------------------------- o que falta
    def _on(self) -> bool:
        st = self.db.settings()
        return bool(st.get("tickets_enabled") and st.get("tickets_write"))

    def jobs(self, now: datetime | None = None) -> list[dict]:
        now, st, on = now or datetime.now(), self.db.settings(), self._on()
        since = str(st.get("tickets_write_since") or "9")
        out = []
        # o comentário vai ou muda depois de parado GRACE_S, e só com a tarefa concluída
        for r in self.db.all(
            "SELECT k.*, t.completed_at, t.done_note, t.updated_at FROM tickets k JOIN tasks t ON t.id = k.task_id "
            "WHERE t.removed_at IS NULL AND t.completed_at IS NOT NULL AND k.state != 'moved' "
            "AND t.done_note != k.note"
        ):
            still = max(str(r["completed_at"]), str(r["updated_at"] or ""))
            if not (r["push"] or (on and str(r["completed_at"]) >= since)):
                continue
            if (now - datetime.fromisoformat(still)).total_seconds() < GRACE_S:
                continue
            if self._note_bad.get(r["id"], (0, 0.0))[1] <= time.monotonic():
                out.append({"op": "note", "id": r["id"], "note": r["done_note"], "old": r["note_id"]})  # fmt: skip
        for r in self.db.all(
            "SELECT k.*, t.completed_at FROM tickets k JOIN tasks t ON t.id = k.task_id "
            "WHERE t.removed_at IS NULL AND ((k.sent = '' AND k.state = 'open' AND t.completed_at IS NOT NULL) "
            "OR (k.sent = 'closed' AND t.completed_at IS NULL))"
        ):
            if r["sent"]:
                if on:
                    out.append({"op": "reopen", "id": r["id"], "was": r["was"]})
                continue
            done = str(r["completed_at"])
            age = (now - datetime.fromisoformat(done)).total_seconds()
            if r["push"] or (on and done >= since and age >= GRACE_S):
                out.append({"op": "close", "id": r["id"]})
        return out

    # -------------------------------------------------- mandar
    def spot(self) -> dict:
        return place(self.tickets.base())

    def round(self, show: bool = False) -> None:
        if not self.web or (time.monotonic() < self._next and not show):
            return
        with self._lock:
            jobs, spot = self.jobs(), self.spot()
            if not (jobs or show) or not spot:
                return
            self.state = "busy"
            try:
                titles = self.tickets.titles()  # só com endereço colado
                jobs = [{**j, "title": titles.get(j["id"], "")} for j in jobs]
                first = next(({"id": i, "title": t} for i, t in titles.items()), {})
                got = self.web.run(spot, [{"op": "check", **first}, *jobs] if show else jobs, show)
            except NeedLogin:
                self._failed("TRK-807")
                return
            except OSError as exc:
                self._failed("TRK-809", exc)
                return
            first = got.pop(0) if show else {}
            bad = problem(first) if show else ""
            why = detail(first) if bad else ""
            changed = False
            for job, r in zip(jobs, got, strict=True):
                code = problem(r)
                if job["op"] == "note" and r.get("http") not in (None, 401):  # o Status não espera
                    self._no_note(job, detail(r))
                    continue
                if code:
                    bad, why = bad or code, why or detail(r)
                    log.warning("lista: chamado %s não mudou: %s", job["id"], detail(r))
                    continue
                changed = changed or not (r.get("same") or job["op"] == "note")
                self._sent(job, r)
            if bad:
                self._failed(bad, why=why)
            else:
                self.forget()
                self.state = "ok"
                self.tickets.linked()
        if changed:
            try:
                self.tickets.ask()  # os outros Tracks veem na próxima leitura
            except Invalid:
                log.info("lista: mudou, mas o pedido de atualização não foi gravado")

    def _sent(self, job: dict, r: dict) -> None:
        ts = datetime.now().timestamp()
        if job["op"] == "note":
            self._note_bad.pop(job["id"], None)
            sent = {"note": job["note"], "note_id": str(r.get("id") or "")}
            if self.db.scalar("SELECT push FROM tickets WHERE id = ?", (job["id"],)) == "note":
                sent["push"] = ""
            self.tickets._save(job["id"], **sent)
            log.info("lista: comentário do chamado %s em dia", job["id"])
            return
        if job["op"] == "close":
            was = "" if r.get("same") else str(r.get("was") or "")
            left = self.db.one("SELECT 1 FROM tickets k JOIN tasks t ON t.id = k.task_id "
                               "WHERE k.id = ? AND k.push != '' AND t.done_note != k.note", (job["id"],))  # fmt: skip
            push = "note" if left else ""  # pelo botão: falta o comentário
            self.tickets._save(job["id"], sent="closed", sent_ts=ts, was=was, push=push)
        else:
            self.tickets._save(job["id"], sent="", sent_ts=ts, was="", push="", state="open")
        log.info(
            "lista: chamado %s %s", job["id"], "encerrado" if job["op"] == "close" else "reaberto"
        )

    def _no_note(self, job: dict, why: str) -> None:
        """A lista recusou o comentário: tenta mais algumas vezes, avisa e para."""
        n = self._note_bad.get(job["id"], (0, 0.0))[0] + 1
        log.warning("lista: comentário do chamado %s não foi: %s", job["id"], why)
        if n <= NOTE_TRIES:
            self._note_bad[job["id"]] = (n, time.monotonic() + RETRY_S[0] * n)
            return
        errors.record("TRK-813", why)
        self._sent(job, {"id": job["old"]})  # não insiste; se a pessoa mudar o texto, tenta de novo
        self.tickets._say("💬 O comentário não foi para a lista",
                          f"Chamado {job['id']}. {errors.CODES['TRK-813'][2]} (TRK-813)")  # fmt: skip

    def _failed(self, code: str, exc: BaseException | None = None, why: str = "") -> None:
        self.state = "login" if code == "TRK-807" else "error"
        self.error = errors.tag(code)
        self._next = time.monotonic() + RETRY_S[min(self._fails, len(RETRY_S) - 1)]
        self._fails += 1
        if self._noted != (code, why):  # anota cada motivo novo; o aviso é um só por código
            self._noted = (code, why)
            errors.record(code, why, exc=exc)
        if self._told == code:
            return
        self._told = code
        jobs = self.jobs()
        n = sum(j["op"] != "note" for j in jobs)
        if jobs and not n:
            self.tickets._say("💬 Falta levar o comentário para a lista", errors.CODES[code][2])
        if n:
            self.tickets._say("🎫 Falta encerrar na lista",
                              f"{'1 chamado concluído' if n == 1 else f'{n} chamados concluídos'} no Track ainda não mudou na lista.\n{errors.CODES[code][2]}")  # fmt: skip

    # -------------------------------------------------- tela
    def login(self) -> None:
        """Botão Entrar: mostra a janela da lista (em segundo plano: a tela não espera)."""
        if not self.web:
            raise Invalid("Só funciona na janela do programa.")
        if not self.spot():
            raise Invalid(
                "Ainda não sei o endereço da lista. Cole o link dela em Configurações › Chamados."
            )
        if self.state == "busy":
            raise Invalid("Já estou falando com a lista. Espere um instante.")
        self.state, self._next = "busy", 0.0
        threading.Thread(target=self._login, name="lista-entrar", daemon=True).start()

    def _login(self) -> None:
        try:
            self.round(show=True)
        except Exception as exc:
            log.warning("lista: falha ao entrar", exc_info=True)
            self._failed("TRK-809", exc)

    def forget(self) -> None:
        """O endereço da lista mudou: o que falhou no antigo não vale mais."""
        self.error, self._fails, self._next, self._told, self._noted = "", 0, 0.0, "", ()
        if self.state != "busy":
            self.state = ""

    def push(self, tid: int) -> None:
        """Botão "Encerrar na lista" de um chamado já concluído aqui."""
        row = self.db.one(
            "SELECT k.id FROM tickets k JOIN tasks t ON t.id = k.task_id WHERE k.id = ? "
            "AND k.state = 'open' AND t.completed_at IS NOT NULL AND t.removed_at IS NULL", (tid,))  # fmt: skip
        if not row:
            raise Invalid("Conclua a tarefa no Quadro primeiro.")
        if not self.web:
            raise Invalid("Só funciona na janela do programa.")
        if not self.spot():
            raise Invalid(
                "Ainda não sei o endereço da lista. Cole o link dela em Configurações › Chamados."
            )
        self.tickets._save(tid, push="ask", sent="")
        self._next = 0.0
        self._wake.set()

    def status(self) -> dict:
        return {
            "on": bool(self.db.settings().get("tickets_write")),
            "can": bool(self.web),
            "state": self.state,
            "error": self.error,
            "ready": bool(self.spot()),
            "waiting": len(self.jobs()),
        }
