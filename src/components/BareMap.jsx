import { useState, useMemo, useEffect } from 'react';
import { MapContainer, TileLayer, CircleMarker, Circle, Popup, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { ACTIVE, WITHDRAWN, isCounted } from '../../api/_lib/case-status.js';

// A withdrawn case is drawn hollow and dashed so it reads as neither active nor resolved: APHIS
// listed it and then dropped it from its export, which is a different thing from a case closing.
function markerStyle(status) {
  if (status === ACTIVE) {
    return { radius: 10, pathOptions: { color: '#9B1B30', fillColor: '#9B1B30', fillOpacity: 0.7, weight: 2 } };
  }
  if (status === WITHDRAWN) {
    return { radius: 7, pathOptions: { color: '#666666', fillColor: '#666666', fillOpacity: 0.12, weight: 2, dashArray: '3 3' } };
  }
  return { radius: 7, pathOptions: { color: '#999999', fillColor: '#999999', fillOpacity: 0.7, weight: 2 } };
}

function FitBounds({ bounds }) {
  const map = useMap();
  if (bounds) map.fitBounds(bounds, { padding: [40, 40] });
  return null;
}

export default function BareMap({ cases, quarantineZones, height = 400, showSlider = true, showLegend = true, lastChecked }) {
  const caseRank = useMemo(() => {
    const map = {};
    cases.forEach((c, i) => { map[c.id] = i + 1; });
    return map;
  }, [cases]);

  const dates = useMemo(() => [...new Set(cases.map(c => c.date))].sort(), [cases]);
  const [dateIndex, setDateIndex] = useState(dates.length - 1);

  useEffect(() => {
    setDateIndex(dates.length - 1);
  }, [dates.length]);

  const filteredCases = useMemo(
    () => cases.filter(c => c.date <= dates[dateIndex]),
    [cases, dates, dateIndex]
  );

  // The pins include withdrawn cases -- they are drawn dashed and the legend says so -- but the
  // label counts cases, and a withdrawn one is not one. Without this the slider reads "249 cases"
  // directly beneath a "248 TOTAL" headline.
  const countedFiltered = useMemo(() => filteredCases.filter(isCounted), [filteredCases]);

  const bounds = useMemo(() => {
    if (!cases.length) return null;
    const lats = cases.map(c => c.lat);
    const lngs = cases.map(c => c.lng);
    return [[Math.min(...lats) - 1, Math.min(...lngs) - 1], [Math.max(...lats) + 1, Math.max(...lngs) + 1]];
  }, [cases]);

  return (
    <div style={{ height, position: 'relative' }}>
      <div className="map-container" style={{ height: '100%' }}>
        <MapContainer
          center={[30.5, -100]}
          zoom={6}
          scrollWheelZoom={true}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"
            attribution="Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ"
          />
          <FitBounds bounds={bounds} />

          {quarantineZones.filter(z => z.active).map((zone, i) => (
            <Circle
              key={`qz-${i}`}
              center={zone.center}
              radius={zone.radiusMiles * 1609.34}
              pathOptions={{
                color: '#C47F17',
                fillColor: '#C47F17',
                fillOpacity: 0.08,
                weight: 1,
                dashArray: '6 4',
              }}
            >
              <Popup>
                <strong>{zone.name}</strong><br />
                Est. {new Date(zone.established + 'T00:00:00').toLocaleDateString()}<br />
                Radius: {zone.radiusMiles} mi
              </Popup>
            </Circle>
          ))}

          {filteredCases.map(c => (
            <CircleMarker
              key={c.id}
              center={[c.lat, c.lng]}
              {...markerStyle(c.status)}
            >
              <Popup>
                <strong>Case #{caseRank[c.id]} — {c.species}</strong><br />
                {c.animal}, {c.county} Co., {c.state}<br />
                {new Date(c.date + 'T00:00:00').toLocaleDateString()}<br />
                <span className="popup-status">{c.status}</span><br />
                <em style={{ fontSize: '0.75rem', color: '#999' }}>{c.notes}</em>
              </Popup>
            </CircleMarker>
          ))}
        </MapContainer>
      </div>

      {showSlider && (
        <div className="date-slider-container">
          <label>Timeline:</label>
          <input
            type="range"
            min={0}
            max={dates.length - 1}
            value={dateIndex}
            onChange={e => setDateIndex(Number(e.target.value))}
          />
          <span className="date-slider-value">
            {new Date(dates[dateIndex] + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            {' '}({countedFiltered.length} case{countedFiltered.length !== 1 ? 's' : ''})
          </span>
        </div>
      )}

      {showLegend && (
        <div className="map-legend">
          <div className="legend-item"><div className="legend-dot active"></div> Active case</div>
          <div className="legend-item"><div className="legend-dot inactive"></div> Resolved</div>
          <div className="legend-item"><div className="legend-dot withdrawn"></div> Withdrawn by APHIS</div>
          <div className="legend-item"><div className="legend-dot quarantine"></div> Quarantine zone</div>
        </div>
      )}
      {lastChecked && (
        <div className="data-source-note">
          USDA dashboard checked {new Date(lastChecked).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          {' · '}No new cases since {dates.length > 0 ? new Date(dates[dates.length - 1] + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'N/A'}
        </div>
      )}
    </div>
  );
}
