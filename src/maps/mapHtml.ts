export const mapHtml = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<link href="https://unpkg.com/maplibre-gl@5.20.0/dist/maplibre-gl.css" rel="stylesheet" />
<style>
  html, body, #map { margin: 0; height: 100%; background: #090D12; }
  .maplibregl-ctrl-attrib { font-size: 10px; background: rgba(9,13,18,.7); color: #F5F7FA; }
  .maplibregl-ctrl-attrib a { color: #F5F7FA; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/maplibre-gl@5.20.0/dist/maplibre-gl.js"></script>
<script>
  const styleUrl = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
  let map;
  let ready = false;
  let pending = null;
  let lastFocus = 0;
  function send(message) {
    const data = JSON.stringify(message);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(data);
  }
  function circle(lat, lng, radius) {
    const ring = [];
    const earth = 6371000;
    for (let i = 0; i <= 64; i++) {
      const bearing = (Math.PI * 2 * i) / 64;
      const ang = radius / earth;
      const lat1 = lat * Math.PI / 180;
      const lng1 = lng * Math.PI / 180;
      const lat2 = Math.asin(Math.sin(lat1) * Math.cos(ang) + Math.cos(lat1) * Math.sin(ang) * Math.cos(bearing));
      const lng2 = lng1 + Math.atan2(Math.sin(bearing) * Math.sin(ang) * Math.cos(lat1), Math.cos(ang) - Math.sin(lat1) * Math.sin(lat2));
      ring.push([lng2 * 180 / Math.PI, lat2 * 180 / Math.PI]);
    }
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
  }
  function point(item, color, label) {
    return { type: 'Feature', properties: { color, label }, geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] } };
  }
  function render(command) {
    if (!ready) { pending = command; return; }
    const boundary = circle(command.center.latitude, command.center.longitude, command.radiusM);
    map.getSource('boundary').setData(boundary);
    const jail = command.jail ? { type: 'FeatureCollection', features: [point(command.jail, '#FFC400', 'Jail')] } : { type: 'FeatureCollection', features: [] };
    map.getSource('jail').setData(jail);
    const me = command.me ? { type: 'FeatureCollection', features: [point(command.me, command.me.color, 'You')] } : { type: 'FeatureCollection', features: [] };
    map.getSource('me').setData(me);
    map.getSource('mates').setData({ type: 'FeatureCollection', features: (command.teammates || []).map((item) => point(item, item.color, item.label)) });
    map.getSource('reveals').setData({ type: 'FeatureCollection', features: (command.reveals || []).map((item) => ({ ...circle(item.latitude, item.longitude, item.radiusM), properties: { label: item.label, stale: item.stale } })) });
    if (command.focusToken && command.focusToken !== lastFocus) {
      lastFocus = command.focusToken;
      const target = command.me || command.center;
      map.easeTo({ center: [target.longitude, target.latitude], zoom: command.me ? 17 : 15 });
    }
  }
  function boot() {
    map = new maplibregl.Map({ container: 'map', style: styleUrl, center: [-88, 42], zoom: 15, attributionControl: true });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    map.on('load', () => {
      map.addSource('boundary', { type: 'geojson', data: circle(42, -88, 200) });
      map.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': '#FF6534', 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': '#FF6534', 'line-width': 2 } });
      map.addSource('reveals', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'reveals', type: 'fill', source: 'reveals', paint: { 'fill-color': '#FF365F', 'fill-opacity': 0.18 } });
      map.addLayer({ id: 'reveals-line', type: 'line', source: 'reveals', paint: { 'line-color': '#FF365F', 'line-width': 1.5 } });
      map.addSource('jail', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'jail', type: 'circle', source: 'jail', paint: { 'circle-radius': 8, 'circle-color': '#FFC400', 'circle-stroke-width': 2, 'circle-stroke-color': '#090D12' } });
      map.addSource('mates', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'mates', type: 'circle', source: 'mates', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#090D12' } });
      map.addSource('me', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': '#F5F7FA' } });
      ready = true;
      send({ type: 'ready' });
      if (pending) render(pending);
    });
    map.on('click', (event) => send({ type: 'pick', latitude: event.lngLat.lat, longitude: event.lngLat.lng }));
    map.on('error', () => send({ type: 'error', message: 'Map tiles failed to load. You can still use your GPS fix.' }));
  }
  window.addEventListener('message', (event) => {
    try { render(JSON.parse(event.data)); } catch (e) {}
  });
  document.addEventListener('message', (event) => {
    try { render(JSON.parse(event.data)); } catch (e) {}
  });
  if (window.maplibregl) boot();
  else send({ type: 'error', message: 'The map library did not load.' });
</script>
</body>
</html>`
