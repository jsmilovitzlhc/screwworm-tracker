import { useMemo } from 'react';
import { MapContainer, TileLayer, CircleMarker, Circle, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import useCaseData from '../hooks/useCaseData';
import { ACTIVE, WITHDRAWN } from '../../api/_lib/case-status.js';

// At widget scale a dashed outline is invisible, so a withdrawn case is simply dimmer than a
// resolved one rather than carrying the same grey as a case that genuinely closed.
const WITHDRAWN_COLOR = (status) => (status === WITHDRAWN ? '#C8C8C8' : '#999999');

function FitBounds({ bounds }) {
  const map = useMap();
  if (bounds) map.fitBounds(bounds, { padding: [15, 15], animate: false });
  return null;
}

export default function WidgetLayout() {
  const { data, countedCases, activeCases, states, species } = useCaseData();

  const bounds = useMemo(() => {
    if (!data.confirmedCases.length) return null;
    const lats = data.confirmedCases.map(c => c.lat);
    const lngs = data.confirmedCases.map(c => c.lng);
    return [
      [Math.min(...lats) - 0.5, Math.min(...lngs) - 0.5],
      [Math.max(...lats) + 0.5, Math.max(...lngs) + 0.5],
    ];
  }, [data]);

  return (
    <a
      href="https://meatingplace.com/meatingplace-screwworm-tracker/"
      target="_blank"
      rel="noopener noreferrer"
      className="widget-root widget-link"
    >
      <div className="widget-header">
        <div className="widget-header-left">
          <div className="widget-alert-dot" />
          <span className="widget-title">Meatingplace Screwworm Tracker</span>
        </div>
      </div>

      <div className="widget-stats">
        <div className="widget-stat">
          <span className="widget-stat-num">{countedCases.length}</span>
          <span className="widget-stat-label">Cases</span>
        </div>
        <div className="widget-stat-divider" />
        <div className="widget-stat">
          <span className="widget-stat-num">{activeCases.length}</span>
          <span className="widget-stat-label">Active</span>
        </div>
        <div className="widget-stat-divider" />
        <div className="widget-stat">
          <span className="widget-stat-num">{states.length}</span>
          <span className="widget-stat-label">States</span>
        </div>
        <div className="widget-stat-divider" />
        <div className="widget-stat">
          <span className="widget-stat-num">{species.length}</span>
          <span className="widget-stat-label">Species</span>
        </div>
      </div>

      <div className="widget-map">
        <MapContainer
          center={[30.5, -100]}
          zoom={6}
          scrollWheelZoom={false}
          dragging={false}
          zoomControl={false}
          attributionControl={false}
          doubleClickZoom={false}
          touchZoom={false}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}" />
          <FitBounds bounds={bounds} />

          {data.quarantineZones.filter(z => z.active).map((zone, i) => (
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
            />
          ))}

          {data.confirmedCases.map(c => (
            <CircleMarker
              key={c.id}
              center={[c.lat, c.lng]}
              radius={c.status === ACTIVE ? 7 : 5}
              pathOptions={{
                color: c.status === ACTIVE ? '#9B1B30' : WITHDRAWN_COLOR(c.status),
                fillColor: c.status === ACTIVE ? '#9B1B30' : WITHDRAWN_COLOR(c.status),
                fillOpacity: 0.7,
                weight: 2,
              }}
            />
          ))}
        </MapContainer>
      </div>

      <div className="widget-cta">
        <svg className="widget-cta-icon" viewBox="0 0 24 24" fill="currentColor" stroke="none">
          <path d="M4 2l12 9.5L10.5 13l4 7.5-2 1-4-7.5L4 18V2z" />
        </svg>
        Track Now
      </div>
    </a>
  );
}
