(async function initAdminPortal() {
  const user = await CivicAPI.getCurrentUser();
  if (!user) {
    window.location.href = '/login.html?tab=admin-login';
    return;
  }
  if (user.role !== 'admin') {
    window.location.href = '/dashboard.html';
    return;
  }

  document.getElementById('adminNameLabel').textContent = user.full_name;
  document.getElementById('logoutBtn').addEventListener('click', () => CivicAPI.logout());
  CivicAPI.initChangePasswordButton('#changePasswordBtn');

  let latestComplaints = [];

  const container = document.getElementById('adminComplaintsContainer');
  const modal = document.getElementById('adminModal');
  const modalTitle = document.getElementById('adminModalTitle');
  const modalBody = document.getElementById('adminModalBody');

  async function refreshStats() {
    const stats = await CivicAPI.request('/api/stats');
    document.getElementById('adminTotal').textContent = stats.total;
    document.getElementById('adminPending').textContent = stats.pending;
    document.getElementById('adminProgress').textContent = stats.in_progress;
    document.getElementById('adminResolved').textContent = stats.resolved;
    if (stats.byPriority) {
      document.getElementById('countCritical').textContent = stats.byPriority.critical;
      document.getElementById('countHigh').textContent = stats.byPriority.high;
      document.getElementById('countMedium').textContent = stats.byPriority.medium;
      document.getElementById('countLow').textContent = stats.byPriority.low;
    }

    const rate = stats.total > 0 ? Math.round((stats.resolved / stats.total) * 100) : 0;
    document.getElementById('resolutionRateLabel').textContent = `Resolution Rate: ${rate}% (${stats.resolved}/${stats.total})`;

    const barsEl = document.getElementById('categoryBars');
    const categories = stats.byCategory || [];
    const maxCount = categories.reduce((m, row) => Math.max(m, row.count), 0) || 1;
    barsEl.innerHTML = categories.length === 0
      ? '<p style="margin: 0; color: var(--text-muted); font-size: 0.86rem;">No complaints recorded yet.</p>'
      : categories.map((row) => `
          <div class="bar-row">
            <div class="bar-row-head">
              <span>${CivicAPI.escapeHtml(row.category)}</span>
              <span>${row.count}</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width: ${Math.round((row.count / maxCount) * 100)}%;"></div>
            </div>
          </div>
        `).join('');

    // Build ward-wise summary across all complaints
    try {
      const allData = await CivicAPI.request('/api/complaints?scope=all');
      const wardMap = new Map();
      for (const c of allData.complaints || []) {
        const ward = c.reporter_ward || 'Unspecified';
        if (!wardMap.has(ward)) {
          wardMap.set(ward, { ward, total: 0, open: 0, resolved: 0 });
        }
        const entry = wardMap.get(ward);
        entry.total += 1;
        if (c.status === 'Resolved') entry.resolved += 1;
        else entry.open += 1;
      }
      const wardRows = Array.from(wardMap.values()).sort((a, b) => b.total - a.total);
      document.getElementById('wardSummaryBody').innerHTML = wardRows.length === 0
        ? '<tr><td colspan="4" style="color: var(--text-muted);">No ward data yet.</td></tr>'
        : wardRows.map((w) => `
            <tr>
              <td>${CivicAPI.escapeHtml(w.ward)}</td>
              <td>${w.total}</td>
              <td>${w.open}</td>
              <td>${w.resolved}</td>
            </tr>
          `).join('');
    } catch {
      document.getElementById('wardSummaryBody').innerHTML = '';
    }
  }

  function syncPriorityChips(selectedPriority) {
    document.querySelectorAll('#priorityStrip .priority-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.priority === selectedPriority);
    });
  }

  async function loadAllComplaints() {
    const params = new URLSearchParams({ scope: 'all' });
    const search = document.getElementById('adminSearch').value.trim();
    const status = document.getElementById('adminStatusFilter').value;
    const category = document.getElementById('adminCategoryFilter').value;
    const priority = document.getElementById('adminPriorityFilter').value;
    const sort = document.getElementById('adminSortOrder').value;
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (category) params.set('category', category);
    if (priority) params.set('priority', priority);
    if (sort) params.set('sort', sort);

    container.innerHTML = '<div class="empty-state">Loading complaints...</div>';

    try {
      const data = await CivicAPI.request(`/api/complaints?${params.toString()}`);
      const list = data.complaints || [];
      latestComplaints = list;
      if (list.length === 0) {
        container.innerHTML = '<div class="empty-state">No complaints found for the selected filters.</div>';
        return;
      }

      container.innerHTML = list.map((c) => `
        <article class="complaint-card">
          <div class="complaint-top">
            <div>
              <span class="tracking-code">${CivicAPI.escapeHtml(c.tracking_code)}</span>
              <strong style="margin-left: 8px; font-size: 1.05rem;">${CivicAPI.escapeHtml(c.title)}</strong>
            </div>
            <div class="badge-group">
              <span class="priority-badge ${CivicAPI.priorityClass(c.priority)}">${CivicAPI.escapeHtml(c.priority || 'Medium')} Priority</span>
              <span class="status-badge ${CivicAPI.statusClass(c.status)}">${CivicAPI.escapeHtml(c.status)}</span>
            </div>
          </div>
          <div class="complaint-meta">
            <span><strong>Category:</strong> ${CivicAPI.escapeHtml(c.category)}</span>
            <span><strong>Location:</strong> ${CivicAPI.escapeHtml(c.location)}</span>
            <span><strong>Resident:</strong> ${CivicAPI.escapeHtml(c.reporter_name)} (${CivicAPI.escapeHtml(c.reporter_ward)})</span>
            <span><strong>Contact:</strong> ${CivicAPI.escapeHtml(c.reporter_phone)} • ${CivicAPI.escapeHtml(c.reporter_email)}</span>
          </div>
          <div class="complaint-body-row">
            ${CivicAPI.renderCardPhotos(c)}
            <p style="margin: 0; color: var(--text-muted); font-size: 0.93rem;">${CivicAPI.escapeHtml(c.description)}</p>
          </div>
          ${c.admin_remarks ? `<div style="background: var(--surface-alt); padding: 10px 12px; border-radius: 8px; font-size: 0.88rem;"><strong>Current Remarks:</strong> ${CivicAPI.escapeHtml(c.admin_remarks)}</div>` : ''}
          <div class="complaint-actions">
            <small style="color: var(--text-muted);">Submitted: ${CivicAPI.formatDate(c.created_at)} • Updated: ${CivicAPI.formatDate(c.updated_at)}</small>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="btn btn-primary btn-sm review-btn" data-id="${c.id}">Inspect &amp; Update Status</button>
              <button type="button" class="btn btn-danger btn-sm admin-del-btn" data-id="${c.id}">Delete</button>
            </div>
          </div>
        </article>
      `).join('');
    } catch (err) {
      container.innerHTML = `<div class="empty-state">${CivicAPI.escapeHtml(err.message)}</div>`;
    }
  }

  async function openReviewModal(id) {
    const data = await CivicAPI.request(`/api/complaints/${id}`);
    const c = data.complaint;
    const history = data.history || [];

    modalTitle.textContent = `Review ${c.tracking_code}`;
    modalBody.innerHTML = `
      <div style="display: flex; justify-content: space-between; gap: 10px; align-items: center; flex-wrap: wrap;">
        <strong>${CivicAPI.escapeHtml(c.title)}</strong>
        <div class="badge-group">
          <span class="priority-badge ${CivicAPI.priorityClass(c.priority)}">${CivicAPI.escapeHtml(c.priority || 'Medium')} Priority</span>
          <span class="status-badge ${CivicAPI.statusClass(c.status)}">${CivicAPI.escapeHtml(c.status)}</span>
        </div>
      </div>
      <div class="complaint-meta" style="margin: 10px 0;">
        <span><strong>Category:</strong> ${CivicAPI.escapeHtml(c.category)}</span>
        <span><strong>Location:</strong> ${CivicAPI.escapeHtml(c.location)}</span>
        <span><strong>Resident:</strong> ${CivicAPI.escapeHtml(c.reporter_name)} (${CivicAPI.escapeHtml(c.reporter_phone || '')})</span>
      </div>
      <p style="margin: 8px 0;">${CivicAPI.escapeHtml(c.description)}</p>
      ${CivicAPI.renderModalPhotos(c) || '<p style="font-size: 0.88rem; color: var(--text-muted);">No photograph attached.</p>'}

      <form id="statusUpdateForm" class="form-grid" style="margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border);">
        <div class="form-row-2">
          <div class="form-group">
            <label for="newStatusSelect">Update Resolution Status</label>
            <select id="newStatusSelect" class="form-control" required>
              <option value="Pending" ${c.status === 'Pending' ? 'selected' : ''}>Pending</option>
              <option value="In Progress" ${c.status === 'In Progress' ? 'selected' : ''}>In Progress</option>
              <option value="Resolved" ${c.status === 'Resolved' ? 'selected' : ''}>Resolved</option>
            </select>
          </div>
          <div class="form-group">
            <label for="newPrioritySelect">Work Priority Level</label>
            <select id="newPrioritySelect" class="form-control" required>
              <option value="Critical" ${c.priority === 'Critical' ? 'selected' : ''}>Critical</option>
              <option value="High" ${c.priority === 'High' ? 'selected' : ''}>High</option>
              <option value="Medium" ${(c.priority || 'Medium') === 'Medium' ? 'selected' : ''}>Medium</option>
              <option value="Low" ${c.priority === 'Low' ? 'selected' : ''}>Low</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label for="adminRemarksInput">Official Remarks / Action Taken</label>
          <textarea id="adminRemarksInput" class="form-control" placeholder="Describe inspection findings, assigned crew, or resolution note...">${CivicAPI.escapeHtml(c.admin_remarks || '')}</textarea>
        </div>
        <div class="form-group">
          <label for="resolutionPhotoInput">Resolution Proof Photo (After Repair — Optional, PNG/JPG/WEBP)</label>
          <input type="file" id="resolutionPhotoInput" class="form-control" accept="image/png,image/jpeg,image/webp">
          <div id="resolutionPreviewBox" class="photo-preview-box" style="display: ${c.resolution_photo_path ? 'block' : 'none'};">
            <img id="resolutionPreviewImg" ${c.resolution_photo_path ? `src="${CivicAPI.escapeHtml(c.resolution_photo_path)}"` : ''} alt="Resolution proof preview">
            <div style="margin-top: 8px;">
              <button type="button" class="btn btn-outline btn-sm" id="clearResolutionPhotoBtn">Remove Proof Photo</button>
            </div>
          </div>
        </div>
        <button type="submit" class="btn btn-primary">Save Status Update</button>
      </form>

      <h4 style="margin: 18px 0 8px;">Audit History</h4>
      <div class="timeline">
        ${history.map((h) => `
          <div class="timeline-item">
            <div><strong>${CivicAPI.escapeHtml(h.new_status)}</strong> <small>• ${CivicAPI.formatDate(h.changed_at)}</small></div>
            <div style="font-size: 0.9rem; color: var(--text-muted);">${CivicAPI.escapeHtml(h.remarks || '')}</div>
            <small>By ${CivicAPI.escapeHtml(h.actor_name)} (${CivicAPI.escapeHtml(h.actor_role)})</small>
          </div>
        `).join('')}
      </div>
    `;

    modal.classList.add('open');

    let resolutionPhotoData = null;
    let removeResolutionPhoto = false;
    const resPhotoInput = document.getElementById('resolutionPhotoInput');
    const resPreviewBox = document.getElementById('resolutionPreviewBox');
    const resPreviewImg = document.getElementById('resolutionPreviewImg');

    resPhotoInput.addEventListener('change', async () => {
      const file = resPhotoInput.files[0];
      if (!file) return;
      try {
        resolutionPhotoData = await CivicAPI.readImageFile(file);
        removeResolutionPhoto = false;
        resPreviewImg.src = resolutionPhotoData;
        resPreviewBox.style.display = 'block';
      } catch (err) {
        resPhotoInput.value = '';
        CivicAPI.showToast(err.message);
      }
    });

    document.getElementById('clearResolutionPhotoBtn').addEventListener('click', () => {
      resolutionPhotoData = null;
      removeResolutionPhoto = true;
      resPhotoInput.value = '';
      resPreviewImg.removeAttribute('src');
      resPreviewBox.style.display = 'none';
    });

    document.getElementById('statusUpdateForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const status = document.getElementById('newStatusSelect').value;
        const priority = document.getElementById('newPrioritySelect').value;
        const admin_remarks = document.getElementById('adminRemarksInput').value.trim();
        const res = await CivicAPI.request(`/api/complaints/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({
            status,
            priority,
            admin_remarks,
            resolutionPhotoData,
            removeResolutionPhoto
          })
        });
        modal.classList.remove('open');
        CivicAPI.showToast(res.message);
        await Promise.all([refreshStats(), loadAllComplaints()]);
      } catch (err) {
        CivicAPI.showToast(err.message);
      }
    });
  }

  container.addEventListener('click', async (e) => {
    const reviewBtn = e.target.closest('.review-btn');
    if (reviewBtn) {
      try {
        await openReviewModal(reviewBtn.dataset.id);
      } catch (err) {
        CivicAPI.showToast(err.message);
      }
      return;
    }

    const delBtn = e.target.closest('.admin-del-btn');
    if (delBtn) {
      if (!window.confirm('Delete this complaint permanently?')) return;
      try {
        await CivicAPI.request(`/api/complaints/${delBtn.dataset.id}`, { method: 'DELETE' });
        CivicAPI.showToast('Complaint deleted.');
        await Promise.all([refreshStats(), loadAllComplaints()]);
      } catch (err) {
        CivicAPI.showToast(err.message);
      }
    }
  });

  document.getElementById('priorityStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('.priority-chip');
    if (!chip) return;
    const val = chip.dataset.priority;
    document.getElementById('adminPriorityFilter').value = val;
    syncPriorityChips(val);
    loadAllComplaints();
  });

  document.getElementById('adminSearch').addEventListener('input', loadAllComplaints);
  document.getElementById('adminStatusFilter').addEventListener('change', loadAllComplaints);
  document.getElementById('adminCategoryFilter').addEventListener('change', loadAllComplaints);
  document.getElementById('adminPriorityFilter').addEventListener('change', (e) => {
    syncPriorityChips(e.target.value);
    loadAllComplaints();
  });
  document.getElementById('adminSortOrder').addEventListener('change', loadAllComplaints);
  document.getElementById('refreshAdminBtn').addEventListener('click', () => Promise.all([refreshStats(), loadAllComplaints()]));

  function csvEscape(val) {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    if (!latestComplaints.length) {
      CivicAPI.showToast('No complaints to export for current filters.');
      return;
    }
    const headers = [
      'Tracking Code',
      'Title',
      'Category',
      'Priority',
      'Status',
      'Location',
      'Ward',
      'Resident Name',
      'Phone',
      'Email',
      'Description',
      'Admin Remarks',
      'Submitted At',
      'Updated At'
    ];
    const rows = latestComplaints.map((c) => [
      c.tracking_code,
      c.title,
      c.category,
      c.priority || 'Medium',
      c.status,
      c.location,
      c.reporter_ward,
      c.reporter_name,
      c.reporter_phone || '',
      c.reporter_email || '',
      c.description,
      c.admin_remarks || '',
      c.created_at,
      c.updated_at
    ]);
    const csvContent = [headers, ...rows]
      .map((line) => line.map(csvEscape).join(','))
      .join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `CivicConnect_Report_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    CivicAPI.showToast(`Exported ${latestComplaints.length} complaints to CSV.`);
  });

  document.getElementById('printReportBtn').addEventListener('click', () => {
    window.print();
  });

  document.getElementById('closeAdminModalBtn').addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });

  await Promise.all([refreshStats(), loadAllComplaints()]);
})();
