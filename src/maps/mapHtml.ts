import { colors } from '@/theme'

export function mapDocument(styleUrl: string) {
  const style = JSON.stringify(styleUrl)
  const you = JSON.stringify(colors.mapYou)
  const boundary = JSON.stringify(colors.mapBoundary)
  const reveal = JSON.stringify(colors.mapReveal)
  const jail = JSON.stringify(colors.mapJail)
  const ink = JSON.stringify(colors.mapInk)
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<link href="https://unpkg.com/maplibre-gl@5.20.0/dist/maplibre-gl.css" rel="stylesheet" />
<style>
  html, body, #map { margin: 0; height: 100%; background: #e8eef2; }
  .maplibregl-ctrl-attrib { font-size: 10px; background: rgba(255,255,255,.92); color: #202124; }
  .maplibregl-ctrl-attrib a { color: #1a73e8; }
  .tag {
    pointer-events: none;
    background: #fff;
    color: #202124;
    border: 1px solid #dadce0;
    border-radius: 2px;
    padding: 2px 6px;
    font: 600 11px/1.3 -apple-system, BlinkMacSystemFont, sans-serif;
    font-variant-numeric: tabular-nums;
    box-shadow: 0 1px 2px rgba(0,0,0,.28);
    white-space: nowrap;
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tag.you { color: #174ea6; border-color: #1a73e8; }
  .tag.reveal { color: #0e4c54; border-color: #27d9e7; }
  .tag.stale { color: #5c6770; border: 1px dashed #27d9e7; }
  .tag.jail { background: #ffc400; color: #090b0e; border-color: #202124; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/maplibre-gl@5.20.0/dist/maplibre-gl.js"></script>
<script>
  const styleUrl = ${style};
  const YOU = ${you};
  const BOUNDARY = ${boundary};
  const REVEAL = ${reveal};
  const JAIL = ${jail};
  const INK = ${ink};
  let map;
  let ready = false;
  let pending = null;
  let lastFocus = 0;
  const labels = new Map();
  function send(message) {
    const data = JSON.stringify(message);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(data);
  }
  function circle(lat, lng, radius) {
    const ring = [];
    const earth = 6371000;
    const steps = radius < 80 ? 48 : 64;
    for (let i = 0; i <= steps; i++) {
      const bearing = (Math.PI * 2 * i) / steps;
      const ang = radius / earth;
      const lat1 = lat * Math.PI / 180;
      const lng1 = lng * Math.PI / 180;
      const lat2 = Math.asin(Math.sin(lat1) * Math.cos(ang) + Math.cos(lat1) * Math.sin(ang) * Math.cos(bearing));
      const lng2 = lng1 + Math.atan2(Math.sin(bearing) * Math.sin(ang) * Math.cos(lat1), Math.cos(ang) - Math.sin(lat1) * Math.sin(lat2));
      ring.push([lng2 * 180 / Math.PI, lat2 * 180 / Math.PI]);
    }
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
  }
  function empty() { return { type: 'FeatureCollection', features: [] }; }
  function setLabel(id, longitude, latitude, text, tone) {
    let marker = labels.get(id);
    if (longitude == null || latitude == null || !text) {
      if (marker) { marker.remove(); labels.delete(id); }
      return;
    }
    if (!marker) {
      const el = document.createElement('div');
      el.className = 'tag';
      marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([longitude, latitude]).addTo(map);
      labels.set(id, marker);
    }
    const el = marker.getElement();
    el.className = 'tag' + (tone ? ' ' + tone : '');
    el.textContent = text;
    marker.setLngLat([longitude, latitude]);
  }
  function clearLabels(prefix) {
    for (const [id, marker] of labels) {
      if (id.startsWith(prefix)) { marker.remove(); labels.delete(id); }
    }
  }
  function render(command) {
    if (!ready) { pending = command; return; }
    const arena = command.showArena !== false;
    const attrib = document.querySelector('.maplibregl-ctrl-bottom-left');
    if (attrib) attrib.style.marginBottom = (command.chromeInsetBottom || 12) + 'px';
    map.getSource('boundary').setData(arena ? circle(command.center.latitude, command.center.longitude, command.radiusM) : empty());
    const accuracy = arena && command.me && command.me.accuracy > 0
      ? { type: 'FeatureCollection', features: [circle(command.me.latitude, command.me.longitude, command.me.accuracy)] }
      : empty();
    map.getSource('accuracy').setData(accuracy);
    map.getSource('pickups').setData({
      type: 'FeatureCollection',
      features: (command.pickups || []).map((item) => {
        const feature = circle(item.latitude, item.longitude, item.radiusM);
        feature.properties = { color: item.color || '#A855F7' };
        return feature;
      }),
    });
    map.getSource('pickup-points').setData({
      type: 'FeatureCollection',
      features: (command.pickups || []).map((item) => ({
        type: 'Feature',
        properties: { color: item.color || '#A855F7' },
        geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] },
      })),
    });
    clearLabels('pickup:');
    (command.pickups || []).forEach((item) => setLabel('pickup:' + (item.id || item.label), item.longitude, item.latitude, item.label || 'Pickup', 'reveal'));
    map.getSource('reveals').setData({
      type: 'FeatureCollection',
      features: (command.reveals || []).map((item) => {
        const feature = circle(item.latitude, item.longitude, item.radiusM);
        feature.properties = { stale: !!item.stale };
        return feature;
      }),
    });
    map.getSource('me').setData(command.me ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [command.me.longitude, command.me.latitude] } }] } : empty());
    map.getSource('mates').setData({
      type: 'FeatureCollection',
      features: (command.teammates || []).map((item) => ({ type: 'Feature', properties: { color: item.color || '#188038' }, geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] } })),
    });
    map.getSource('jail').setData(arena && command.jail ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [command.jail.longitude, command.jail.latitude] } }] } : empty());
    setLabel('jail', arena && command.jail ? command.jail.longitude : null, arena && command.jail ? command.jail.latitude : null, arena && command.jail ? 'Jail' : '', 'jail');
    setLabel('me', command.me ? command.me.longitude : null, command.me ? command.me.latitude : null, command.me ? 'You' : '', 'you');
    clearLabels('mate:');
    (command.teammates || []).forEach((item) => setLabel('mate:' + (item.id || item.label), item.longitude, item.latitude, item.label || '', 'team'));
    clearLabels('reveal:');
    (command.reveals || []).forEach((item) => setLabel('reveal:' + (item.id || item.label), item.longitude, item.latitude, item.label || 'Runner', item.stale ? 'stale' : 'reveal'));
    if (command.focusToken && command.focusToken !== lastFocus) {
      lastFocus = command.focusToken;
      const target = command.me || command.center;
      map.easeTo({ center: [target.longitude, target.latitude], zoom: arena ? (command.me ? 17 : 15) : 2 });
    }
  }
  function control(message) {
    if (!ready || !map) return;
    if (message.zoom > 0) map.zoomIn({ duration: 180 });
    else if (message.zoom < 0) map.zoomOut({ duration: 180 });
    if (message.north) map.easeTo({ bearing: 0, pitch: 0, duration: 180 });
  }
  function handle(raw) {
    let message;
    try { message = JSON.parse(raw); } catch (e) { return; }
    if (message && message.type === 'control') { control(message); return; }
    render(message);
  }
  function boot() {
    map = new maplibregl.Map({
      container: 'map',
      style: styleUrl,
      center: [0, 20],
      zoom: 2,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: true,
      touchPitch: false,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    map.on('rotate', () => send({ type: 'bearing', bearing: map.getBearing() }));
    map.on('load', () => {
      map.addSource('boundary', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': BOUNDARY, 'fill-opacity': 0.1 } });
      map.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': BOUNDARY, 'line-width': 3 } });
      map.addSource('pickups', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'pickups-fill', type: 'fill', source: 'pickups', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'pickups-line', type: 'line', source: 'pickups', paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [1.2, 1] } });
      map.addSource('pickup-points', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'pickup-points', type: 'circle', source: 'pickup-points', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } });
      map.addSource('reveals', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'reveals-fill', type: 'fill', source: 'reveals', paint: { 'fill-color': REVEAL, 'fill-opacity': ['case', ['==', ['get', 'stale'], true], 0.08, 0.16] } });
      map.addLayer({ id: 'reveals-line', type: 'line', source: 'reveals', filter: ['!=', ['get', 'stale'], true], paint: { 'line-color': REVEAL, 'line-width': 2 } });
      map.addLayer({ id: 'reveals-line-stale', type: 'line', source: 'reveals', filter: ['==', ['get', 'stale'], true], paint: { 'line-color': REVEAL, 'line-width': 2, 'line-dasharray': [1.4, 1.2] } });
      map.addSource('accuracy', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'accuracy-fill', type: 'fill', source: 'accuracy', paint: { 'fill-color': YOU, 'fill-opacity': 0.14 } });
      map.addLayer({ id: 'accuracy-line', type: 'line', source: 'accuracy', paint: { 'line-color': YOU, 'line-width': 1.5 } });
      map.addSource('jail', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'jail', type: 'circle', source: 'jail', paint: { 'circle-radius': 8, 'circle-color': JAIL, 'circle-stroke-width': 2, 'circle-stroke-color': INK } });
      map.addSource('mates', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'mates', type: 'circle', source: 'mates', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } });
      map.addSource('me', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 12, 'circle-color': '#ffffff' } });
      map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 7, 'circle-color': YOU } });
      ready = true;
      send({ type: 'ready' });
      if (pending) render(pending);
    });
    map.on('click', (event) => send({ type: 'pick', latitude: event.lngLat.lat, longitude: event.lngLat.lng }));
    map.on('error', () => send({ type: 'error', message: 'Map tiles failed to load. You can still use your GPS fix.' }));
  }
  window.addEventListener('message', (event) => handle(event.data));
  document.addEventListener('message', (event) => handle(event.data));
  if (window.maplibregl) boot();
  else send({ type: 'error', message: 'The map library did not load.' });
</script>
</body>
</html>`
}
