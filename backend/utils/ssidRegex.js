// Build the radcheck Called-Station-Id regex '(:A|:B)$' from a comma-separated SSID list.
// SSIDs are escaped so metacharacters (e.g. '.*') match literally. Returns null when the list is empty.
const ssidRegex = (ssidList) => {
    const list = (ssidList || '').split(',').map(s => s.trim()).filter(Boolean)
        .map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return list.length ? `(:${list.join('|:')})$` : null;
};

module.exports = ssidRegex;
