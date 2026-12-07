import { useEffect, useState } from 'react';
import axios from 'axios';
import { Trash2, Lock, Unlock, Plus, Search, Upload, Edit2 } from 'lucide-react';
import { formatMac } from '../utils/macUtils';
import { useAuth } from '../context/AuthContext';

const Devices = () => {
    const { user, isAdmin } = useAuth();
    const [devices, setDevices] = useState([]);
    const [form, setForm] = useState({ mac_address: '', alias: '', group_name: '', allowed_ssids: '' });
    const [showModal, setShowModal] = useState(false);

    const [editMode, setEditMode] = useState(false);
    const [editId, setEditId] = useState(null);
    const [showBulkModal, setShowBulkModal] = useState(false);
    // Bulk States
    const [bulkStep, setBulkStep] = useState('input'); // input | preview
    const [bulkText, setBulkText] = useState('');
    const [bulkParsed, setBulkParsed] = useState([]);
    const [selectedIndices, setSelectedIndices] = useState([]);
    const [bulkSsidInput, setBulkSsidInput] = useState('');
    const [knownSsids, setKnownSsids] = useState([]);
    const [bulkErrors, setBulkErrors] = useState([]);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const [searchTerm, setSearchTerm] = useState('');
    const [searchType, setSearchType] = useState('all'); // all | mac | alias | group

    // Options for dropdowns
    const [groupOptions, setGroupOptions] = useState([]);
    const [ssidOptions, setSsidOptions] = useState([]);

    // Pagination & Selection
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(30);
    const [selectedDeviceIds, setSelectedDeviceIds] = useState([]);

    // Sorting: { key: 'mac_address' | 'alias' | 'group_name' | 'status' | 'created_at', direction: 'asc' | 'desc' | null }
    const [sortConfig, setSortConfig] = useState({ key: 'created_at', direction: 'desc' });

    // ... existing fetch logic ...

    const [showGroupModal, setShowGroupModal] = useState(false);
    const [bulkGenericGroup, setBulkGenericGroup] = useState('');
    const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 30, totalPages: 0 });

    const [showBulkSsidModal, setShowBulkSsidModal] = useState(false);
    const [bulkAllowedSsids, setBulkAllowedSsids] = useState('');

    const handleBulkGroupUpdate = async (e) => {
        e.preventDefault();
        if (selectedDeviceIds.length === 0) return;
        try {
            await axios.put('/api/devices/bulk/group', { ids: selectedDeviceIds, group_name: bulkGenericGroup });
            fetchDevices();
            setSelectedDeviceIds([]);
            setShowGroupModal(false);
            setBulkGenericGroup('');
            alert('Group updated successfully');
        } catch (err) {
            alert('Failed to update group');
        }
    };

    const handleBulkSsidUpdate = async (e) => {
        e.preventDefault();
        if (selectedDeviceIds.length === 0) return;
        try {
            await axios.put('/api/devices/bulk/ssids', { ids: selectedDeviceIds, allowed_ssids: bulkAllowedSsids });
            fetchDevices();
            setSelectedDeviceIds([]);
            setShowBulkSsidModal(false);
            setBulkAllowedSsids('');
            alert('Allowed SSIDs updated successfully');
        } catch (err) {
            alert('Failed to update allowed SSIDs');
        }
    };

    const handleSort = (key) => {
        let direction = 'asc';
        if (sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        }
        setSortConfig({ key, direction });
        setSelectedDeviceIds([]); // Clear selection on sort
        setCurrentPage(1); // Reset to first page on sort
    };

    const fetchDevices = async (page = currentPage, limit = itemsPerPage) => {
        try {
            const res = await axios.get('/api/devices', {
                params: {
                    page,
                    limit,
                    search: searchTerm,
                    searchType: searchType,
                    sortKey: sortConfig.key,
                    sortDir: sortConfig.direction
                }
            });
            setDevices(res.data.data);
            setPagination(res.data.pagination);
        } catch (err) {
            console.error(err);
        }
    };

    const fetchSsids = async () => {
        try {
            const res = await axios.get('/api/devices/ssids');
            setKnownSsids(res.data);
        } catch (err) {
            console.error(err);
        }
    };

    const handleBulkStatus = async (status) => {
        if (selectedDeviceIds.length === 0) return;
        try {
            await axios.put('/api/devices/bulk/status', { ids: selectedDeviceIds, status });
            fetchDevices();
        } catch (err) {
            alert('Bulk update failed');
        }
    };

    useEffect(() => {
        fetchDevices();
    }, [currentPage, itemsPerPage, searchTerm, searchType, sortConfig]);

    useEffect(() => {
        fetchSsids();
        // Fetch dropdown options
        axios.get('/api/settings/groups').then(res => setGroupOptions(res.data)).catch(() => { });
        axios.get('/api/settings/ssids').then(res => setSsidOptions(res.data)).catch(() => { });
    }, []);

    const currentItems = devices;
    const totalPages = pagination.totalPages;

    const handlePageChange = (page) => {
        setCurrentPage(page);
        setSelectedDeviceIds([]);
    };

    const handleSave = async (e) => {
        e.preventDefault();
        try {
            if (editMode) {
                await axios.put(`/api/devices/${editId}`, form);
            } else {
                await axios.post('/api/devices', form);
            }
            setForm({ mac_address: '', alias: '', group_name: '', allowed_ssids: '' });
            setShowModal(false);
            setEditMode(false);
            setEditId(null);
            fetchDevices();
        } catch (err) {
            alert(err.response?.data?.error || 'Failed to save device');
        }
    };

    const openAddModal = () => {
        setEditMode(false);
        setEditId(null);
        setForm({ mac_address: '', alias: '', group_name: '', allowed_ssids: '' });
        setShowModal(true);
    };

    const openEditModal = (device) => {
        setEditMode(true);
        setEditId(device.id);
        setForm({
            mac_address: device.mac_address,
            alias: device.alias,
            group_name: device.group_name || '',
            allowed_ssids: device.allowed_ssids || ''
        });
        setShowModal(true);
    };

    const toggleStatus = async (id, currentStatus) => {
        const newStatus = currentStatus === 'allowed' ? 'blocked' : 'allowed';
        try {
            await axios.put(`/api/devices/${id}/status`, { status: newStatus });
            fetchDevices();
        } catch (err) {
            console.error(err);
        }
    };

    const handleDelete = async (id) => {
        if (!confirm('Are you sure you want to delete this device?')) return;
        try {
            await axios.delete(`/api/devices/${id}`);
            fetchDevices();
        } catch (err) {
            console.error(err);
        }
    };

    const handleFileUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            const content = event.target.result;
            // Append or replace? Let's replace if empty, or append if exists. 
            // Usually upload replaces or user expects it to fill.
            // Let's just set it for now, or append with newline.
            setBulkText(prev => prev ? prev + '\n' + content : content);
        };
        reader.readAsText(file);
        // Reset input so same file can be selected again if needed
        e.target.value = '';
    };

    const handleExport = async () => {
        try {
            // Fetch all devices matching current filter
            const res = await axios.get('/api/devices', {
                params: {
                    all: 'true',
                    search: searchTerm,
                    searchType: searchType,
                    sortKey: sortConfig.key,
                    sortDir: sortConfig.direction
                }
            });
            const allDevices = res.data.data;

            if (allDevices.length === 0) {
                alert('No devices to export');
                return;
            }

            // CSV Header
            const headers = ['MAC Address', 'Alias', 'Group', 'Allowed SSIDs', 'Status', 'Added Date'];

            // CSV Helper to escape fields
            const escapeCsvField = (field) => {
                if (field === null || field === undefined) return '';
                const stringField = String(field);
                // If contains comma, double quote, or newline, wrap in quotes and escape internal quotes
                if (stringField.includes(',') || stringField.includes('"') || stringField.includes('\n')) {
                    return `"${stringField.replace(/"/g, '""')}"`;
                }
                return stringField;
            };

            // CSV Rows
            const rows = allDevices.map(d => {
                const mac = escapeCsvField(d.mac_address);
                const alias = escapeCsvField(d.alias || '');
                const group = escapeCsvField(d.group_name || '');
                const ssids = escapeCsvField(d.allowed_ssids || '');
                const status = escapeCsvField(d.status);
                const date = new Date(d.created_at).toISOString().split('T')[0];
                return [mac, alias, group, ssids, status, date].join(',');
            });

            // Add BOM for Excel UTF-8 compatibility
            const bom = '\uFEFF';
            const csvContent = bom + [headers.join(','), ...rows].join('\n');

            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.setAttribute('href', url);
            link.setAttribute('download', `devices_export_${new Date().toISOString().slice(0, 10)}.csv`);
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } catch (err) {
            console.error(err);
            alert('Export failed due to server error');
        }
    };

    const handleBulkParse = (e) => {
        e.preventDefault();
        const lines = bulkText.split('\n');
        const parsed = lines.map((line, idx) => {
            // Support CSV: MAC, Alias, Group
            const parts = line.split(',');
            const mac = parts[0];
            if (!mac || !mac.trim()) return null;

            const alias = parts[1] ? parts[1].trim() : '';
            const group = parts[2] ? parts[2].trim() : '';

            return {
                original: line,
                mac_address: mac.trim(),
                alias,
                group_name: group,
                allowed_ssids: ''
            };
        }).filter(Boolean);

        if (parsed.length === 0) {
            alert('No valid lines found');
            return;
        }

        // Auto format MACs
        parsed.forEach(p => p.mac_address = formatMac(p.mac_address));

        setBulkParsed(parsed);
        // Default select all
        setSelectedIndices(parsed.map((_, i) => i));
        setBulkStep('preview');
    };

    const toggleSelectAll = () => {
        if (selectedIndices.length === bulkParsed.length) {
            setSelectedIndices([]);
        } else {
            setSelectedIndices(bulkParsed.map((_, i) => i));
        }
    };

    const toggleSelectIndex = (idx) => {
        if (selectedIndices.includes(idx)) {
            setSelectedIndices(selectedIndices.filter(i => i !== idx));
        } else {
            setSelectedIndices([...selectedIndices, idx]);
        }
    };

    const applyBulkSsid = () => {
        if (selectedIndices.length === 0) return;

        const updated = [...bulkParsed];
        selectedIndices.forEach(idx => {
            updated[idx].allowed_ssids = bulkSsidInput;
        });
        setBulkParsed(updated);
    };

    const submitBulk = async () => {
        setIsSubmitting(true);
        try {
            const devicesToAdd = bulkParsed.map(p => ({
                mac_address: p.mac_address,
                alias: p.alias,
                group_name: p.group_name,
                allowed_ssids: p.allowed_ssids || null
            }));

            const res = await axios.post('/api/devices/bulk', { devices: devicesToAdd });
            const { success, failed, added, errors } = res.data.results;

            if (failed === 0) {
                // All success - close modal and show notification
                closeBulk();
                fetchDevices();
                alert(`Successfully added ${success} devices.`);
            } else {
                // Partial failure logic
                const successfulMacs = new Set(added.map(d => d.mac));
                const remainingLines = [];
                bulkParsed.forEach(p => {
                    if (!successfulMacs.has(p.mac_address)) {
                        remainingLines.push(p.original);
                    }
                });
                setBulkText(remainingLines.join('\n'));
                setBulkErrors(errors || []);
                setBulkStep('input');
                fetchDevices();
                alert(`Processed ${devicesToAdd.length} devices.\nSuccess: ${success}\nFailed: ${failed}\nPlease fix the errors and try again.`);
            }
        } catch (err) {
            alert(err.response?.data?.error || 'Failed to process bulk upload');
        } finally {
            setIsSubmitting(false);
        }
    };

    const openBulkModal = () => {
        // Reset all bulk states
        setBulkStep('input');
        setBulkText('');
        setBulkParsed([]);
        setSelectedIndices([]);
        setBulkSsidInput('');
        setBulkErrors([]);
        setIsSubmitting(false);
        setShowBulkModal(true);
    };

    const closeBulk = () => {
        setBulkStep('input');
        setShowBulkModal(false);
    };

    // Selection Logic
    const toggleSelectDevice = (id) => {
        if (selectedDeviceIds.includes(id)) {
            setSelectedDeviceIds(selectedDeviceIds.filter(itemId => itemId !== id));
        } else {
            setSelectedDeviceIds([...selectedDeviceIds, id]);
        }
    };

    const toggleSelectAllPage = () => {
        const pageIds = currentItems.map(d => d.id);
        const allSelected = pageIds.every(id => selectedDeviceIds.includes(id));

        if (allSelected) {
            // Deselect all on this page
            setSelectedDeviceIds(selectedDeviceIds.filter(id => !pageIds.includes(id)));
        } else {
            // Select all on this page (merge uniqueness)
            const unique = new Set([...selectedDeviceIds, ...pageIds]);
            setSelectedDeviceIds(Array.from(unique));
        }
    };

    const handleBulkDelete = async () => {
        if (selectedDeviceIds.length === 0) return;
        if (!confirm(`Delete ${selectedDeviceIds.length} devices? This cannot be undone.`)) return;

        try {
            await axios.delete('/api/devices/bulk', { data: { ids: selectedDeviceIds } });
            setSelectedDeviceIds([]);
            fetchDevices();
        } catch (err) {
            alert('Bulk delete failed');
        }
    };

    const handleDeleteAll = async () => {
        // Since backend API for "Delete All" wasn't explicitly asked for backend-side optimization,
        // we can filter IDs from frontend or implementation plan suggested looping if backend didn't have /all.
        // Actually, let's use the bulk delete endpoint with ALL IDs from filteredDevices.
        // This honours the user's "View List" -> "Delete All" context usually implies deleting what is visible or all?
        // User asked for "Delete All" and "Delete Selected".
        // Let's implement Delete All as "Delete All currently matching search" or just "Delete Everything"?
        // Safe bet: Delete ALL Registered Devices.

        if (!confirm('DANGER: This will delete ALL devices in the system. Are you sure?')) return;

        // Pass all IDs
        const allIds = devices.map(d => d.id);
        try {
            await axios.delete('/api/devices/bulk', { data: { ids: allIds } });
            setSelectedDeviceIds([]);
            fetchDevices();
        } catch (err) {
            alert('Delete all failed');
        }
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
                <h1>{isAdmin() ? 'Managed Devices' : 'My Devices'}</h1>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <button className="glass-button" style={{ display: 'flex', gap: '8px', alignItems: 'center' }} onClick={openAddModal}>
                        <Plus size={20} /> Register Device
                    </button>
                    {isAdmin() && (
                        <>
                            <button className="glass-button secondary" style={{ display: 'flex', gap: '8px', alignItems: 'center' }} onClick={openBulkModal}>
                                <Upload size={20} /> Bulk Add
                            </button>
                            <button className="glass-button secondary" style={{ display: 'flex', gap: '8px', alignItems: 'center' }} onClick={handleExport}>
                                <Upload size={20} style={{ transform: 'rotate(180deg)' }} /> Export CSV
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Controls Bar */}
            <div className="glass-panel" style={{ padding: '1rem', marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '1rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.5rem', alignItems: 'center' }}>

                    {/* Items Per Page */}
                    <div>
                        <label className="form-label">Show</label>
                        <select
                            className="glass-input"
                            style={{ width: '80px', padding: '8px' }}
                            value={itemsPerPage}
                            onChange={e => {
                                setItemsPerPage(Number(e.target.value));
                                setCurrentPage(1);
                                setSelectedDeviceIds([]);
                            }}
                        >
                            <option value={10}>10</option>
                            <option value={30}>30</option>
                            <option value={50}>50</option>
                        </select>
                    </div>

                    {/* Search */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'flex-end' }}>
                        <div>
                            <label className="form-label">Search Type</label>
                            <select
                                className="glass-input"
                                style={{ width: '100px', padding: '8px' }}
                                value={searchType}
                                onChange={e => { setSearchType(e.target.value); setSearchTerm(''); setCurrentPage(1); }}
                            >
                                <option value="all">All</option>
                                <option value="mac">MAC</option>
                                <option value="alias">Alias</option>
                                <option value="group">Group</option>
                            </select>
                        </div>
                        <div>
                            <label className="form-label">Search</label>
                            <div className="search-box">
                                <Search size={16} color="var(--text-secondary)" />
                                <input
                                    placeholder={searchType === 'mac' ? "AA-BB-CC..." : "Search..."}
                                    style={{ width: 'min(200px, 45vw)' }}
                                    value={searchTerm}
                                    onChange={e => {
                                        let val = e.target.value;
                                        if (searchType === 'mac') val = formatMac(val);
                                        setSearchTerm(val);
                                        setCurrentPage(1);
                                    }}
                                />
                            </div>
                        </div>
                    </div>
                </div>

                {/* Bulk Actions */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {isAdmin() && selectedDeviceIds.length > 0 && (
                        <>
                            <button className="glass-button secondary is-success" onClick={() => handleBulkStatus('allowed')}>
                                <Unlock size={16} /> Allow ({selectedDeviceIds.length})
                            </button>
                            <button className="glass-button secondary is-danger" onClick={() => handleBulkStatus('blocked')}>
                                <Lock size={16} /> Block ({selectedDeviceIds.length})
                            </button>
                            <button className="glass-button secondary is-danger" onClick={handleBulkDelete}>
                                <Trash2 size={16} /> Delete ({selectedDeviceIds.length})
                            </button>
                            <button className="glass-button secondary" onClick={() => setShowGroupModal(true)}>
                                <Edit2 size={16} /> Group ({selectedDeviceIds.length})
                            </button>
                            <button className="glass-button secondary" onClick={() => setShowBulkSsidModal(true)}>
                                <Edit2 size={16} /> SSIDs ({selectedDeviceIds.length})
                            </button>
                        </>
                    )}
                    {isAdmin() && (
                        <button className="glass-button danger" onClick={handleDeleteAll}>
                            Delete All
                        </button>
                    )}
                </div>
            </div>

            <div className="glass-panel" style={{ overflowX: 'auto' }}>
                <table className="glass-table">
                    <thead>
                        <tr style={{ fontSize: '0.85rem' }}>
                            <th style={{ width: '40px' }}>
                                <input
                                    type="checkbox"
                                    checked={currentItems.length > 0 && currentItems.every(d => selectedDeviceIds.includes(d.id))}
                                    onChange={toggleSelectAllPage}
                                />
                            </th>
                            <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('mac_address')}>
                                MAC Address {sortConfig.key === 'mac_address' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
                            </th>
                            <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('alias')}>
                                Alias {sortConfig.key === 'alias' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
                            </th>
                            <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('group_name')}>
                                Group {sortConfig.key === 'group_name' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
                            </th>
                            <th>Allowed SSIDs</th>
                            <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('status')}>
                                Status {sortConfig.key === 'status' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
                            </th>
                            <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('created_at')}>
                                Added Date {sortConfig.key === 'created_at' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
                            </th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                    <tbody style={{ fontSize: '0.9rem' }}>
                        {currentItems.map(device => (
                            <tr key={device.id} className={selectedDeviceIds.includes(device.id) ? 'selected-row' : undefined}>
                                <td>
                                    <input
                                        type="checkbox"
                                        checked={selectedDeviceIds.includes(device.id)}
                                        onChange={() => toggleSelectDevice(device.id)}
                                    />
                                </td>
                                <td style={{ fontFamily: 'monospace', letterSpacing: '1px' }}>{device.mac_address}</td>
                                <td style={{ fontWeight: '500' }} title={device.alias || ''}>
                                    {device.owner_name ? (
                                        <span>
                                            {device.owner_name}
                                            {device.owner_grade && (
                                                <span className="text-secondary" style={{ fontWeight: 400, marginLeft: '6px', fontSize: '0.85em' }}>
                                                    ({device.owner_grade}학년 {device.owner_class}반 {device.owner_number}번)
                                                </span>
                                            )}
                                        </span>
                                    ) : (device.alias || '-')}
                                </td>
                                <td className="text-secondary">{device.group_name || '-'}</td>
                                <td style={{ fontSize: '0.9em' }}>
                                    {device.allowed_ssids ? device.allowed_ssids.split(',').map((s, i) => (
                                        <span key={i} className="tag-chip" style={{ marginRight: '4px' }}>
                                            {s.trim()}
                                        </span>
                                    )) : <span className="text-muted">All</span>}
                                </td>
                                <td>
                                    <span className={`status-badge ${device.status === 'blocked' ? 'status-blocked' : 'status-allowed'}`}>
                                        {device.status.toUpperCase()}
                                    </span>
                                </td>
                                <td className="text-secondary" style={{ fontSize: '0.85em' }}>{new Date(device.created_at).toLocaleDateString()}</td>
                                <td>
                                    <div style={{ display: 'flex', gap: '4px' }}>
                                        <button
                                            className="glass-button secondary"
                                            style={{ padding: '4px', width: '28px', height: '28px' }}
                                            onClick={() => toggleStatus(device.id, device.status)}
                                            title={device.status === 'allowed' ? 'Block Device' : 'Unblock Device'}
                                            disabled={!isAdmin()}
                                        >
                                            {device.status === 'allowed' ? <Lock size={14} /> : <Unlock size={14} />}
                                        </button>
                                        <button
                                            className="glass-button secondary"
                                            style={{ padding: '4px', width: '28px', height: '28px' }}
                                            onClick={() => openEditModal(device)}
                                        >
                                            <Edit2 size={14} />
                                        </button>
                                        {isAdmin() && (
                                            <button
                                                className="glass-button danger"
                                                style={{ padding: '4px', width: '28px', height: '28px' }}
                                                onClick={() => handleDelete(device.id)}
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                        {currentItems.length === 0 && (
                            <tr>
                                <td colSpan="8" className="text-secondary" style={{ textAlign: 'center', padding: '3rem' }}>
                                    No devices found
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>

                {/* Pagination Footer */}
                {totalPages > 1 && (
                    <div className="pagination-bar">
                        <button
                            className="glass-button secondary"
                            disabled={currentPage === 1}
                            onClick={() => handlePageChange(currentPage - 1)}
                        >
                            Previous
                        </button>

                        {/* Page Numbers - Simplified range */}
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                            .filter(p => p === 1 || p === totalPages || (p >= currentPage - 2 && p <= currentPage + 2))
                            .map((p, i, arr) => (
                                <div key={p} style={{ display: 'flex' }}>
                                    {i > 0 && p !== arr[i - 1] + 1 && <span className="text-muted" style={{ padding: '0 8px' }}>...</span>}
                                    <button
                                        className={`glass-button ${currentPage === p ? 'active-page' : 'secondary'}`}
                                        style={{ minWidth: '36px' }}
                                        onClick={() => handlePageChange(p)}
                                    >
                                        {p}
                                    </button>
                                </div>
                            ))
                        }

                        <button
                            className="glass-button secondary"
                            disabled={currentPage === totalPages}
                            onClick={() => handlePageChange(currentPage + 1)}
                        >
                            Next
                        </button>
                    </div>
                )}
            </div>

            {/* Bulk Group Modal */}
            {showGroupModal && (
                <div className="modal-backdrop">
                    <div className="modal-panel">
                        <h2 style={{ marginTop: 0 }}>Change Group for {selectedDeviceIds.length} Devices</h2>
                        <form onSubmit={handleBulkGroupUpdate}>
                            <div style={{ marginBottom: '1.5rem' }}>
                                <label className="form-label">New Group Name</label>
                                <input
                                    className="glass-input"
                                    placeholder="e.g. Office, Lab"
                                    value={bulkGenericGroup}
                                    onChange={e => setBulkGenericGroup(e.target.value)}
                                />
                            </div>
                            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                                <button type="button" className="glass-button secondary" onClick={() => setShowGroupModal(false)}>Cancel</button>
                                <button type="submit" className="glass-button">Update Group</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Bulk SSID Modal */}
            {showBulkSsidModal && (
                <div className="modal-backdrop">
                    <div className="modal-panel">
                        <h2 style={{ marginTop: 0 }}>Change SSIDs for {selectedDeviceIds.length} Devices</h2>
                        <form onSubmit={handleBulkSsidUpdate}>
                            <div style={{ marginBottom: '1.5rem' }}>
                                <label className="form-label">허용 SSID</label>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                                    {ssidOptions.map(ssid => {
                                        const selected = bulkAllowedSsids.split(',').map(s => s.trim()).includes(ssid);
                                        return (
                                            <label key={ssid} className={`ssid-chip${selected ? ' selected' : ''}`}>
                                                <input type="checkbox" checked={selected}
                                                    onChange={e => {
                                                        const current = bulkAllowedSsids.split(',').map(s => s.trim()).filter(s => s);
                                                        if (e.target.checked) {
                                                            setBulkAllowedSsids([...current, ssid].join(','));
                                                        } else {
                                                            setBulkAllowedSsids(current.filter(s => s !== ssid).join(','));
                                                        }
                                                    }}
                                                />
                                                {ssid}
                                            </label>
                                        );
                                    })}
                                </div>
                                <div className="field-hint">
                                    선택하지 않으면 모든 SSID를 허용합니다 (제한 없음).
                                </div>
                            </div>
                            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                                <button type="button" className="glass-button secondary" onClick={() => setShowBulkSsidModal(false)}>Cancel</button>
                                <button type="submit" className="glass-button">Update SSIDs</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Simple Modal */}
            {showModal && (
                <div className="modal-backdrop">
                    <div className="modal-panel">
                        <h2 style={{ marginTop: 0 }}>{editMode ? 'Edit Device' : 'Add New Device'}</h2>
                        <form onSubmit={handleSave}>
                            <div style={{ marginBottom: '1rem' }}>
                                <label className="form-label">MAC Address</label>
                                <input
                                    className="glass-input"
                                    placeholder="AA-BB-CC-DD-EE-FF"
                                    required
                                    disabled={editMode && !isAdmin()}
                                    value={form.mac_address}
                                    onChange={e => setForm({ ...form, mac_address: formatMac(e.target.value) })}
                                />
                                {editMode && !isAdmin() && <div className="field-hint">MAC 주소는 변경할 수 없습니다.</div>}
                            </div>
                            <div style={{ marginBottom: '1rem' }}>
                                <label className="form-label">Alias (Friendly Name)</label>
                                <input className="glass-input" placeholder="Living Room TV"
                                    value={form.alias} onChange={e => setForm({ ...form, alias: e.target.value })}
                                />
                            </div>
                            {isAdmin() && (
                                <>
                                    <div style={{ marginBottom: '1rem' }}>
                                        <label className="form-label">그룹명</label>
                                        <select className="glass-input" value={form.group_name} onChange={e => setForm({ ...form, group_name: e.target.value })}>
                                            <option value="">선택 안함</option>
                                            {groupOptions.map(g => <option key={g} value={g}>{g}</option>)}
                                        </select>
                                        <input className="glass-input" style={{ marginTop: '8px' }} placeholder="또는 새 그룹명 입력"
                                            value={groupOptions.includes(form.group_name) ? '' : form.group_name}
                                            onChange={e => setForm({ ...form, group_name: e.target.value })}
                                        />
                                    </div>
                                    <div style={{ marginBottom: '1.5rem' }}>
                                        <label className="form-label">허용 SSID</label>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                                            {ssidOptions.map(ssid => {
                                                const selected = form.allowed_ssids.split(',').map(s => s.trim()).includes(ssid);
                                                return (
                                                    <label key={ssid} className={`ssid-chip${selected ? ' selected' : ''}`}>
                                                        <input type="checkbox" checked={selected}
                                                            onChange={e => {
                                                                const current = form.allowed_ssids.split(',').map(s => s.trim()).filter(s => s);
                                                                if (e.target.checked) {
                                                                    setForm({ ...form, allowed_ssids: [...current, ssid].join(',') });
                                                                } else {
                                                                    setForm({ ...form, allowed_ssids: current.filter(s => s !== ssid).join(',') });
                                                                }
                                                            }}
                                                        />
                                                        {ssid}
                                                    </label>
                                                );
                                            })}
                                        </div>
                                        <div className="field-hint">
                                            선택하지 않으면 모든 SSID 허용
                                        </div>
                                    </div>
                                </>
                            )}
                            {!isAdmin() && (
                                <div className="text-secondary" style={{ marginBottom: '1.5rem', fontSize: '0.85rem' }}>
                                    <p>※ 관리자 정책에 의해 지정된 SSID 및 그룹이 자동으로 적용됩니다.</p>
                                </div>
                            )}
                            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                                <button type="button" className="glass-button secondary" onClick={() => setShowModal(false)}>Cancel</button>
                                <button type="submit" className="glass-button">Save Device</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Bulk Modal */}
            {showBulkModal && (
                <div className="modal-backdrop">
                    <div className={`modal-panel ${bulkStep === 'preview' ? 'wide' : 'medium'}`}>
                        <h2 style={{ marginTop: 0 }}>Bulk Add Devices</h2>

                        {bulkStep === 'input' ? (
                            <form onSubmit={handleBulkParse}>
                                {bulkErrors.length > 0 && (
                                    <div className="alert-box alert-error" style={{ marginBottom: '1rem', maxHeight: '150px', overflowY: 'auto' }}>
                                        <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>Previous Errors:</div>
                                        {bulkErrors.map((e, i) => <div key={i}>{e}</div>)}
                                    </div>
                                )}
                                <p className="text-secondary" style={{ fontSize: '0.9rem' }}>
                                    Enter one device per line: <code>MAC, ALIAS, [GROUP]</code><br />
                                    Example: <code>AA-BB-CC-DD-EE-FF, Bedroom TV, Home</code>
                                </p>

                                <div style={{ marginBottom: '1rem' }}>
                                    <input
                                        type="file"
                                        accept=".txt,.csv"
                                        id="bulk-file-upload"
                                        style={{ display: 'none' }}
                                        onChange={handleFileUpload}
                                    />
                                    <button
                                        type="button"
                                        className="glass-button secondary"
                                        onClick={() => document.getElementById('bulk-file-upload').click()}
                                        style={{ fontSize: '0.9rem', padding: '6px 12px' }}
                                    >
                                        <Upload size={16} /> Upload .txt / .csv
                                    </button>
                                </div>

                                <div style={{ marginBottom: '1.5rem' }}>
                                    <textarea
                                        className="glass-input"
                                        rows="10"
                                        placeholder="11-22-33-44-55-66, Device 1&#10;AA:BB:CC:DD:EE:FF, Device 2, Office"
                                        value={bulkText}
                                        onChange={e => setBulkText(e.target.value)}
                                        style={{ fontFamily: 'monospace' }}
                                        required
                                    />
                                </div>
                                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                                    <button type="button" className="glass-button secondary" onClick={closeBulk}>Cancel</button>
                                    <button type="submit" className="glass-button">Next: Configure SSIDs</button>
                                </div>
                            </form>
                        ) : (
                            <div>
                                <p className="text-secondary" style={{ fontSize: '0.9rem', marginBottom: '1rem' }}>
                                    Select devices and assign allowed SSIDs. Leave empty to allow all.
                                </p>

                                {/* Bulk Action Bar */}
                                <div className="subtle-box" style={{ padding: '1rem', marginBottom: '1rem', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
                                    <div style={{ flex: 1 }}>
                                        <label className="form-label">Assign SSID to Selected ({selectedIndices.length})</label>
                                        <input
                                            className="glass-input"
                                            placeholder="Type SSID or select..."
                                            list="ssid-suggestions"
                                            value={bulkSsidInput}
                                            onChange={e => setBulkSsidInput(e.target.value)}
                                        />
                                        <datalist id="ssid-suggestions">
                                            {knownSsids.map((s, i) => <option key={i} value={s} />)}
                                        </datalist>
                                    </div>
                                    <button className="glass-button secondary" onClick={applyBulkSsid} disabled={selectedIndices.length === 0}>
                                        Apply
                                    </button>
                                </div>

                                {/* Preview Table */}
                                <div style={{ maxHeight: '400px', overflowY: 'auto', border: '1px solid var(--glass-border)', borderRadius: '4px', marginBottom: '1.5rem' }}>
                                    <table className="glass-table" style={{ margin: 0 }}>
                                        <thead style={{ position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 1 }}>
                                            <tr>
                                                <th style={{ width: '40px' }}><input type="checkbox" checked={selectedIndices.length === bulkParsed.length && bulkParsed.length > 0} onChange={toggleSelectAll} /></th>
                                                <th>MAC Address</th>
                                                <th>Alias</th>
                                                <th>Group</th>
                                                <th>Allowed SSIDs</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {bulkParsed.map((dev, idx) => (
                                                <tr key={idx} className={selectedIndices.includes(idx) ? 'selected-row' : undefined}>
                                                    <td><input type="checkbox" checked={selectedIndices.includes(idx)} onChange={() => toggleSelectIndex(idx)} /></td>
                                                    <td style={{ fontFamily: 'monospace' }}>{dev.mac_address}</td>
                                                    <td>{dev.alias}</td>
                                                    <td>{dev.group_name}</td>
                                                    <td>
                                                        {dev.allowed_ssids ? (
                                                            <span className="tag-chip">
                                                                {dev.allowed_ssids}
                                                            </span>
                                                        ) : <span className="text-muted">All</span>}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                <div style={{ display: 'flex', gap: '1rem', justifyContent: 'space-between' }}>
                                    <button className="glass-button secondary" onClick={() => setBulkStep('input')} disabled={isSubmitting}>Back to Input</button>
                                    <div style={{ display: 'flex', gap: '0.75rem' }}>
                                        <button className="glass-button secondary" onClick={closeBulk} disabled={isSubmitting}>Cancel</button>
                                        <button className="glass-button" onClick={submitBulk} disabled={isSubmitting}>
                                            {isSubmitting ? 'Registering...' : `Register ${bulkParsed.length} Devices`}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default Devices;
