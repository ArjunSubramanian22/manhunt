export function mapDocument(styleUrl: string) {
  const style = JSON.stringify(styleUrl)
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<link href="https://unpkg.com/maplibre-gl@5.20.0/dist/maplibre-gl.css" rel="stylesheet" />
<style>
  html, body, #map { margin: 0; height: 100%; background: #e8eef2; }
  .maplibregl-ctrl-attrib { font-size: 10px; background: rgba(255,255,255,.9); color: #202124; }
  .maplibregl-ctrl-attrib a { color: #1a73e8; }
  .tag {
    transform: translate(-50%, -120%);
    background: #fff;
    color: #202124;
    border: 1px solid #dadce0;
    border-radius: 4px;
    padding: 2px 6px;
    font: 600 12px/1.3 -apple-system, BlinkMacSystemFont, sans-serif;
    box-shadow: 0 1px 3px rgba(0,0,0,.28);
    white-space: nowrap;
  }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/maplibre-gl@5.20.0/dist/maplibre-gl.js"></script>
<script>
  const styleUrl = ${style};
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
  function setLabel(id, longitude, latitude, text) {
    let marker = labels.get(id);
    if (longitude == null || latitude == null || !text) {
      if (marker) { marker.remove(); labels.delete(id); }
      return;
    }
    if (!marker) {
      const el = document.createElement('div');
      el.className = 'tag';
      marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([longitude, latitude]).addTo(map);
      labels.set(id, marker);
    }
    marker.getElement().textContent = text;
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
    map.getSource('boundary').setData(arena ? circle(command.center.latitude, command.center.longitude, command.radiusM) : empty());
    const accuracy = arena && command.me && command.me.accuracy > 0
      ? { type: 'FeatureCollection', features: [circle(command.me.latitude, command.me.longitude, command.me.accuracy)] }
      : empty();
    map.getSource('accuracy').setData(accuracy);
    map.getSource('reveals').setData({
      type: 'FeatureCollection',
      features: (command.reveals || []).map((item) => Object.assign(circle(item.latitude, item.longitude, item.radiusM), { properties: { label: item.label } })),
    });
    map.getSource('me').setData(command.me ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { color: command.me.color || '#1A73E8' }, geometry: { type: 'Point', coordinates: [command.me.longitude, command.me.latitude] } }] } : empty());
    map.getSource('mates').setData({
      type: 'FeatureCollection',
      features: (command.teammates || []).map((item) => ({ type: 'Feature', properties: { color: item.color || '#188038' }, geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] } })),
    });
    map.getSource('jail').setData(arena && command.jail ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [command.jail.longitude, command.jail.latitude] } }] } : empty());
    setLabel('jail', arena && command.jail ? command.jail.longitude : null, arena && command.jail ? command.jail.latitude : null, arena && command.jail ? 'Jail' : '');
    setLabel('me', command.me ? command.me.longitude : null, command.me ? command.me.latitude : null, command.me ? 'You' : '');
    clearLabels('mate:');
    (command.teammates || []).forEach((item) => setLabel('mate:' + (item.id || item.label), item.longitude, item.latitude, item.label || ''));
    clearLabels('reveal:');
    (command.reveals || []).forEach((item) => setLabel('reveal:' + (item.id || item.label), item.longitude, item.latitude, item.label || 'Runner'));
    if (command.focusToken && command.focusToken !== lastFocus) {
      lastFocus = command.focusToken;
      const target = command.me || command.center;
      map.easeTo({ center: [target.longitude, target.latitude], zoom: arena ? (command.me ? 17 : 15) : 2 });
    }
  }
  function boot() {
    map = new maplibregl.Map({ container: 'map', style: styleUrl, center: [0, 20], zoom: 2, attributionControl: true });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    map.on('load', () => {
      map.addSource('boundary', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': '#FF6534', 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': '#E85D04', 'line-width': 3 } });
      map.addSource('reveals', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'reveals-fill', type: 'fill', source: 'reveals', paint: { 'fill-color': '#D93025', 'fill-opacity': 0.16 } });
      map.addLayer({ id: 'reveals-line', type: 'line', source: 'reveals', paint: { 'line-color': '#D93025', 'line-width': 2 } });
      map.addSource('accuracy', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'accuracy-fill', type: 'fill', source: 'accuracy', paint: { 'fill-color': '#1A73E8', 'fill-opacity': 0.16 } });
      map.addLayer({ id: 'accuracy-line', type: 'line', source: 'accuracy', paint: { 'line-color': '#1A73E8', 'line-width': 1.5 } });
      map.addSource('jail', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'jail', type: 'circle', source: 'jail', paint: { 'circle-radius': 8, 'circle-color': '#F9AB00', 'circle-stroke-width': 2, 'circle-stroke-color': '#202124' } });
      map.addSource('mates', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'mates', type: 'circle', source: 'mates', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } });
      map.addSource('me', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } });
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
}
