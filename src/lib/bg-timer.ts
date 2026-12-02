// Timer in un Web Worker: non viene rallentato quando la pagina è in secondo piano.
type Cb = () => void;
let worker: Worker | null = null;
let seq = 0;
const cbs = new Map<number, { cb: Cb; repeat: boolean }>();

function getWorker(): Worker | null {
  if (worker || typeof Worker === "undefined") return worker;
  const src = `const t={};onmessage=(e)=>{const{op,id,ms,repeat}=e.data;if(op==="set"){t[id]=repeat?setInterval(()=>postMessage(id),ms):setTimeout(()=>{postMessage(id);delete t[id]},ms)}else{clearTimeout(t[id]);clearInterval(t[id]);delete t[id]}}`;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
    worker.onmessage = (e: MessageEvent<number>) => {
      const c = cbs.get(e.data);
      if (!c) return;
      if (!c.repeat) cbs.delete(e.data);
      c.cb();
    };
  } catch {
    worker = null;
  }
  return worker;
}

export function bgTimeout(cb: Cb, ms: number): number {
  return schedule(cb, ms, false);
}

export function bgInterval(cb: Cb, ms: number): number {
  return schedule(cb, ms, true);
}

function schedule(cb: Cb, ms: number, repeat: boolean): number {
  const w = getWorker();
  if (!w) return -(repeat ? window.setInterval(cb, ms) : window.setTimeout(cb, ms));
  const id = ++seq;
  cbs.set(id, { cb, repeat });
  w.postMessage({ op: "set", id, ms, repeat });
  return id;
}

export function bgClear(id: number) {
  if (id < 0) {
    clearTimeout(-id);
    clearInterval(-id);
    return;
  }
  cbs.delete(id);
  worker?.postMessage({ op: "clear", id });
}
