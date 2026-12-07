// UniFi device state (Network API 11.x enum) -> Korean badge
const LABELS = {
    ONLINE: '온라인', OFFLINE: '오프라인', UPDATING: '업데이트 중', CONNECTION_INTERRUPTED: '연결 끊김',
    ISOLATED: '고립됨', PENDING_ADOPTION: '채택 대기', GETTING_READY: '준비 중', ADOPTING: '채택 중',
    DELETING: '삭제 중', U5G_INCORRECT_TOPOLOGY: '구성 오류',
};

const ApState = ({ state }) => {
    if (!state) return <span className="text-muted">-</span>;
    const cls = state === 'ONLINE' ? 'status-allowed' : state === 'OFFLINE' ? 'status-blocked' : 'tag-warning';
    return <span className={`status-badge ${cls}`}>{LABELS[state] || state}</span>;
};

export default ApState;
