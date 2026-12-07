import { useEffect, useState } from 'react';
import axios from 'axios';
import { Router, Server, MapPin, Edit2, Trash2, Plus } from 'lucide-react';
import { formatMac } from '../utils/macUtils';

const AccessPoints = () => {
    const [aps, setAps] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [form, setForm] = useState({ id: null, mac_address: '', name: '', location: '' });
    const [isEdit, setIsEdit] = useState(false);
    const [error, setError] = useState('');

    const fetchAps = async () => {
        try {
            setIsLoading(true);
            const res = await axios.get('/api/access-points');
            setAps(Array.isArray(res.data) ? res.data : []);
        } catch (err) {
            console.error(err);
            setAps([]);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchAps();
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        try {
            if (isEdit) {
                await axios.put(`/api/access-points/${form.id}`, form);
            } else {
                await axios.post('/api/access-points', form);
            }
            setShowModal(false);
            setForm({ id: null, mac_address: '', name: '', location: '' });
            fetchAps();
        } catch (err) {
            // Display error inline instead of alert
            setError(err.response?.data?.error || 'Operation failed');
        }
    };

    const handleDelete = async (id) => {
        if (!confirm('Are you sure?')) return;
        try {
            await axios.delete(`/api/access-points/${id}`);
            fetchAps();
        } catch (err) {
            console.error(err);
        }
    };

    const openEdit = (ap) => {
        setForm({ ...ap, mac_address: ap.mac_address || '' });
        setIsEdit(true);
        setError('');
        setShowModal(true);
    };

    const openAdd = (presetMac = '') => {
        setForm({ id: null, mac_address: presetMac, name: '', location: '' });
        setIsEdit(false);
        setError('');
        setShowModal(true);
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
                <h1>Access Points</h1>
                <button className="glass-button" onClick={() => openAdd()}>
                    <Plus size={20} style={{ marginRight: '8px' }} /> Add AP
                </button>
            </div>

            <div className="glass-panel" style={{ overflowX: 'auto' }}>
                <table className="glass-table">
                    <thead>
                        <tr style={{ fontSize: '0.85rem' }}>
                            <th>Name</th>
                            <th>MAC Address</th>
                            <th>Location</th>
                            <th>Active Clients</th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {aps.map((ap, idx) => (
                            <tr key={idx}>
                                <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <Router size={16} color={ap.id ? 'var(--success)' : 'var(--text-secondary)'} />
                                        <span style={{ fontWeight: ap.id ? '600' : 'normal' }}>{ap.name}</span>
                                        {!ap.id && <span className="tag-warning">New</span>}
                                    </div>
                                </td>
                                <td style={{ fontFamily: 'monospace', letterSpacing: '1px' }}>{ap.mac_address}</td>
                                <td>
                                    {ap.location && (
                                        <div className="text-secondary" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <MapPin size={14} /> {ap.location}
                                        </div>
                                    )}
                                </td>
                                <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <span style={{
                                            display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%',
                                            background: ap.active_clients > 0 ? 'var(--success)' : 'var(--dot-inactive)'
                                        }}></span>
                                        {ap.active_clients}
                                    </div>
                                </td>
                                <td>
                                    {ap.id ? (
                                        <div style={{ display: 'flex', gap: '4px' }}>
                                            <button
                                                className="glass-button secondary"
                                                style={{ padding: '4px', width: '28px', height: '28px' }}
                                                onClick={() => openEdit(ap)}
                                            >
                                                <Edit2 size={14} />
                                            </button>
                                            <button
                                                className="glass-button danger"
                                                style={{ padding: '4px', width: '28px', height: '28px' }}
                                                onClick={() => handleDelete(ap.id)}
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    ) : (
                                        <button className="glass-button secondary" style={{ fontSize: '0.85em', padding: '4px 12px' }} onClick={() => openAdd(ap.mac_address || '')}>
                                            Register
                                        </button>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {!isLoading && aps.length === 0 && <div className="text-muted" style={{ padding: '2rem', textAlign: 'center' }}>No APs found</div>}
                {isLoading && <div className="text-secondary" style={{ padding: '2rem', textAlign: 'center' }}>Loading...</div>}
            </div>

            {/* Modal */}
            {
                showModal && (
                    <div className="modal-backdrop">
                        <div className="modal-panel medium">
                            <h2 style={{ marginTop: 0 }}>{isEdit ? 'Edit AP' : 'Register AP'}</h2>
                            {error && (
                                <div className="alert-box alert-error" style={{ marginBottom: '1rem' }}>
                                    {error}
                                </div>
                            )}
                            <form onSubmit={handleSubmit}>
                                <div style={{ marginBottom: '1rem' }}>
                                    <label className="form-label">Friendly Name (Group)</label>
                                    <input className="glass-input" required placeholder="e.g. Conference Room"
                                        value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                                    />
                                    <div className="field-hint">
                                        APs with the same name will be grouped in Dashboard stats.
                                    </div>
                                </div>
                                <div style={{ marginBottom: '1rem' }}>
                                    <label className="form-label">MAC Address</label>
                                    <input className="glass-input" required placeholder="AA-BB-CC-DD-EE-FF" readOnly={isEdit}
                                        value={form.mac_address} onChange={e => setForm({ ...form, mac_address: formatMac(e.target.value) })}
                                    />
                                </div>
                                <div style={{ marginBottom: '1.5rem' }}>
                                    <label className="form-label">Location / Remarks</label>
                                    <input className="glass-input" placeholder="e.g. 2nd Floor, Northeast Corner"
                                        value={form.location} onChange={e => setForm({ ...form, location: e.target.value })}
                                    />
                                </div>
                                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                                    <button type="button" className="glass-button secondary" onClick={() => setShowModal(false)}>Cancel</button>
                                    <button type="submit" className="glass-button">Save</button>
                                </div>
                            </form>
                        </div>
                    </div>
                )
            }
        </div >
    );
};

export default AccessPoints;
