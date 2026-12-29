// What the Android app has beside the page, for walks on a desktop browser. It runs inside the page, so it uses nothing from here.
/** The part of the phone that opens the browser, and the app again. */
export const bridge = () => {
  window.androidBridge = {};
  const plugins = {
    App: { getInfo: () => ({ build: '80' }) },
    Phone: { android: () => ({ version: '17' }) },
    CapacitorHttp: {
      get: () => ({ status: 404, data: '', headers: {} }),
      request: () => ({ status: 404, data: '', headers: {} }),
    },
  };
  window.Capacitor = {
    PluginHeaders: Object.keys(plugins).map(name => ({
      name,
      methods: [
        ...Object.keys(plugins[name]).map(m => ({ name: m, rtype: 'promise' })),
        { name: 'addListener', rtype: 'callback' },
      ],
    })),
    nativePromise: async (p, m, o) => plugins[p][m]?.(o) ?? {},
    nativeCallback: (p, _, o, f) => {
      if (p === 'App' && o.eventName === 'appUrlOpen') window.comeBack = url => f({ url });
      return Promise.resolve('1');
    },
  };
  window.opened = [];
  window.open = url => void window.opened.push(url);
};
