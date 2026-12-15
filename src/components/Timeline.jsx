import { ACTIVE, WITHDRAWN, isCounted } from '../../api/_lib/case-status.js';

export default function Timeline({ cases, internationalTimeline }) {
  const seenStates = new Set();
  const sortedCases = [...cases].sort((a, b) => a.date.localeCompare(b.date));
  const caseEvents = sortedCases.map(c => {
    // A withdrawn case must not claim a state's "New State" marker, nor consume it so that the
    // state's first case APHIS still stands behind loses the badge.
    const isNewState = isCounted(c) && !seenStates.has(c.state);
    if (isCounted(c)) seenStates.add(c.state);
    return {
      date: c.date,
      title: `${c.species} (${c.animal}) — ${c.county} Co., ${c.state}`,
      detail: c.notes,
      type: 'us-case',
      status: c.status,
      isNewState: isNewState && seenStates.size > 1,
    };
  });

  const allEvents = [
    ...internationalTimeline.map(e => ({
      date: e.date,
      title: e.event,
      type: 'international',
    })),
    ...caseEvents,
  ].sort((a, b) => a.date.localeCompare(b.date));

  const formatDate = (dateStr) => {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  };

  return (
    <div className="content-section">
      <div className="section-header">
        <span className="section-icon">📅</span>
        <h3>Outbreak Timeline</h3>
      </div>
      <div className="timeline-scroll">
      <div className="timeline">
        {allEvents.map((event, i) => (
          <div className="timeline-item" key={i}>
            <div className={`timeline-dot ${event.type === 'international' ? 'international' : ''}`} />
            <div className={`timeline-date ${event.type === 'international' ? 'international-date' : ''}`}>
              {formatDate(event.date)}
            </div>
            <div className="timeline-title">{event.title}</div>
            {event.detail && <div className="timeline-detail">{event.detail}</div>}
            {event.status === ACTIVE && (
              <span className={`timeline-badge ${event.isNewState ? 'badge-new-state' : 'badge-active'}`}>
                {event.isNewState ? 'New State' : 'Active'}
              </span>
            )}
            {event.status === WITHDRAWN && (
              <span className="timeline-badge badge-withdrawn">Withdrawn by APHIS</span>
            )}
          </div>
        ))}
      </div>
      </div>
    </div>
  );
}
