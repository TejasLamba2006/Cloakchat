import Module from '../../lib/module';
import { logError, logInfo } from '../../lib/debug';
import { getSnapchatStore } from '../../utils/snapchat';

// Inject extra tweaks into the messaging WASM engine's startup config.
//
// Snapchat starts the engine with `wasm.workerProxy.createMessagingSession(config, ...callbacks)`, where
// `config.tweaks.tweaks` is a Map<number, string> keyed by the engine's tweak enum (module 20606, export `QB`).
// The web app sets ~12 of ~100. We wrap the Comlink proxy so our entries are merged in before the call.
//
// ponytail: research harness. Tweaks come from localStorage `cc_engine_tweaks` as JSON {"<id>": "<value>"} and
// only apply on the next engine start (reload). Promote individual tweaks to real settings once tested.

const STORAGE_KEY = 'cc_engine_tweaks';
const store = getSnapchatStore();

function readTweaks(): Map<number, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return new Map(Object.entries(raw).map(([id, value]) => [Number(id), String(value)]));
  } catch {
    return new Map();
  }
}

let wrapped: any = null;

function wrap(workerProxy: any) {
  if (workerProxy == null || workerProxy === wrapped) return;
  const original = workerProxy.createMessagingSession;
  const patched = new Proxy(workerProxy, {
    get(target, prop, receiver) {
      if (prop !== 'createMessagingSession') return Reflect.get(target, prop, receiver);
      return (config: any, ...rest: any[]) => {
        const extra = readTweaks();
        if (extra.size > 0 && config?.tweaks?.tweaks instanceof Map) {
          for (const [id, value] of extra) config.tweaks.tweaks.set(id, value);
          logInfo('Engine tweaks applied:', Object.fromEntries(extra));
        }
        // Read back by research scripts to confirm what the engine actually received.
        (window as any).__ccEngineTweaks = config?.tweaks?.tweaks;
        return original(config, ...rest);
      };
    },
  });
  wrapped = patched;
  store.setState((draft: any) => {
    draft.wasm.workerProxy = patched;
  });
}

class EngineTweaks extends Module {
  constructor() {
    super('Engine Tweaks');
    store.subscribe(
      (state: any) => state.wasm.workerProxy,
      () => this.load(),
    );
  }

  load() {
    try {
      wrap(store.getState().wasm?.workerProxy);
    } catch (error) {
      logError('Engine tweaks: could not wrap worker proxy', error);
    }
  }
}

export default new EngineTweaks();
