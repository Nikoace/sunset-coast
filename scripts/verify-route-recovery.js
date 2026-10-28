async (page) => {
  await page.goto('http://127.0.0.1:5173/?route=lake&debug=1&seed=review');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(
    () => window.coastDebug && !document.querySelector('[data-action="start"]').disabled,
  );
  const faults = [],
    unexpected = [];
  page.on('pageerror', (e) => unexpected.push(e.message));
  async function fail(kind, mode) {
    const before = await page.evaluate(
      async ({ kind, mode }) => {
        const debug = window.coastDebug;
        if (mode === 'rest') {
          debug.action('start');
          debug.stop('ridge');
          debug.action('interact');
        } else if (mode === 'start') debug.action('choose-route');
        else debug.action('settings');
        document.querySelector('#toast').textContent = '';
        const before = {
          snapshot: debug.snapshot(),
          title: document.querySelector('#rest-title').textContent,
        };
        if (kind === 'capture') {
          const proto = CanvasRenderingContext2D.prototype,
            original = proto.drawImage;
          proto.drawImage = function (source, ...args) {
            if (source === document.querySelector('#world')) {
              proto.drawImage = original;
              throw new Error('injected capture failure');
            }
            return original.call(this, source, ...args);
          };
        } else {
          const proto = WebGL2RenderingContext.prototype;
          const originals = { drawElements: proto.drawElements, drawArrays: proto.drawArrays };
          for (const name of Object.keys(originals))
            proto[name] = function (...args) {
              if (document.body.dataset.switching === 'true') {
                Object.assign(proto, originals);
                throw new Error('injected warmup failure');
              }
              return originals[name].apply(this, args);
            };
        }
        debug.action('route-coast');
        return before;
      },
      { kind, mode },
    );
    await page.waitForFunction(
      () =>
        document.querySelector('#toast').textContent.includes('暂时没准备好') &&
        !window.coastDebug.snapshot().switching,
    );
    const after = await page.evaluate(() => ({
      snapshot: window.coastDebug.snapshot(),
      title: document.querySelector('#rest-title').textContent,
      focus: document.activeElement?.getAttribute('data-action'),
      focusHidden: !!document.activeElement?.closest('[hidden], [inert]'),
      overlayHidden: document.querySelector('.scene-transition').hidden,
      settingsOpen: !document.querySelector('#settings-panel').hidden,
    }));
    if (after.snapshot.route !== 'lake' || !after.overlayHidden || after.focusHidden)
      throw new Error(JSON.stringify(after));
    if (
      mode === 'rest' &&
      (after.snapshot.mode !== 'rest' ||
        after.snapshot.restingStop !== 'ridge' ||
        before.title !== after.title)
    )
      throw new Error('rest not restored');
    if (mode === 'start' && (after.snapshot.mode !== 'start' || after.focus !== 'start'))
      throw new Error('start focus not restored');
    if (mode === 'settings' && !after.settingsOpen) throw new Error('settings not restored');
    faults.push({ kind, mode, ...after });
  }
  await fail('warmup', 'rest');
  await page.screenshot({ path: 'output/playwright/lake-ridge-fixed.png' });
  await fail('capture', 'start');
  await fail('warmup', 'start');
  await fail('warmup', 'settings');
  await page.evaluate(() => window.coastDebug.action('close-settings'));
  const samples = [];
  for (const route of ['coast', 'lake', 'coast', 'lake', 'coast', 'lake']) {
    await page.evaluate((route) => window.coastDebug.action(`route-${route}`), route);
    await page.waitForFunction((route) => {
      const s = window.coastDebug.snapshot();
      return s.route === route && !s.switching && s.graphicsPending === 0;
    }, route);
    const s = await page.evaluate(() => window.coastDebug.snapshot());
    samples.push({ route, geometries: s.geometries, textures: s.textures, cache: s.cachedRoutes });
  }
  const lastLake = samples.filter((s) => s.route === 'lake');
  if (
    lastLake.at(-1).geometries !== lastLake[0].geometries ||
    lastLake.at(-1).textures !== lastLake[0].textures
  )
    throw new Error('resources grew after warmup');
  if (unexpected.length) throw new Error(JSON.stringify(unexpected));
  await page.evaluate((result) => (window.__lakeVerification = result), {
    faults,
    samples,
    unexpected,
  });
  console.log(JSON.stringify({ faults, samples, unexpected }, null, 2));
};
