(async function initDashboard() {
  const user = await CivicAPI.getCurrentUser();
  if (!user) {
    window.location.href = '/login.html';
    return;
  }

  document.getElementById('userNameLabel').textContent = `${user.full_name} (${user.ward_area})`;
  const rolePill = document.getElementById('userRolePill');
  rolePill.textContent = user.role === 'admin' ? 'Admin' : 'Resident';
  if (user.role === 'admin') {
    rolePill.classList.add('admin');
    document.getElementById('adminPortalLink').style.display = 'inline-flex';
  }

  document.getElementById('logoutBtn').addEventListener('click', () => CivicAPI.logout());
  CivicAPI.initChangePasswordButton('#changePasswordBtn');

  let activeScope = 'mine';
  let photoBase64 = null;

  const formAlert = document.getElementById('formAlert');
  const photoInput = document.getElementById('issuePhoto');
  const photoPreviewBox = document.getElementById('photoPreviewBox');
  const photoPreviewImg = document.getElementById('photoPreviewImg');
  const clearPhotoBtn = document.getElementById('clearPhotoBtn');
  const container = document.getElementById('complaintsContainer');
  const modal = document.getElementById('detailModal');
  const modalBody = document.getElementById('modalBody');
  const modalTitle = document.getElementById('modalTitle');

  function showFormAlert(message, type = 'error') {
    formAlert.textContent = message;
    formAlert.className = `alert show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
  }

  function clearPhoto() {
    photoBase64 = null;
    photoInput.value = '';
    photoPreviewBox.style.display = 'none';
    photoPreviewImg.removeAttribute('src');
  }

  clearPhotoBtn.addEventListener('click', clearPhoto);

  photoInput.addEventListener('change', async () => {
    const file = photoInput.files[0];
    if (!file) {
      clearPhoto();
      return;
    }
    try {
      photoBase64 = await CivicAPI.readImageFile(file);
      photoPreviewImg.src = photoBase64;
      photoPreviewBox.style.display = 'block';
    } catch (err) {
      showFormAlert(err.message);
      clearPhoto();
    }
  });

  // GPS / Location Auto-Fill Button
  const detectLocBtn = document.getElementById('detectLocationBtn');
  const locationInput = document.getElementById('issueLocation');
  const locationHint = document.getElementById('locationHint');

  detectLocBtn.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showFormAlert('Geolocation is not supported by your browser.');
      return;
    }

    detectLocBtn.disabled = true;
    detectLocBtn.textContent = 'Locating...';
    locationHint.style.display = 'block';
    locationHint.textContent = 'Fetching device GPS coordinates...';

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lng = pos.coords.longitude.toFixed(5);
        let formatted = `GPS: ${lat}, ${lng}`;

        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          const geoRes = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
            { signal: controller.signal }
          );
          clearTimeout(timer);
          if (geoRes.ok) {
            const geo = await geoRes.json();
            if (geo && geo.display_name) {
              const shortAddr = geo.display_name.split(',').slice(0, 3).join(',').trim();
              formatted = `${shortAddr} (${lat}, ${lng})`.slice(0, 200);
            }
          }
        } catch {
          // Offline or reverse-geocode timeout falls back cleanly to GPS coordinates
        }

        locationInput.value = formatted;
        locationHint.innerHTML = `Captured coordinates: <strong>${lat}, ${lng}</strong> — you can add a landmark if needed.`;
        detectLocBtn.disabled = false;
        detectLocBtn.textContent = 'Use My GPS';
      },
      (err) => {
        const msg = err.code === 1
          ? 'Location permission denied. Please enter the location manually.'
          : 'Could not detect GPS location. Please type the address manually.';
        locationHint.textContent = msg;
        detectLocBtn.disabled = false;
        detectLocBtn.textContent = 'Use My GPS';
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });

  async function refreshMyStats() {
    const mine = await CivicAPI.request('/api/complaints?scope=mine');
    const items = mine.complaints || [];
    document.getElementById('myTotal').textContent = items.length;
    document.getElementById('myPending').textContent = items.filter((c) => c.status === 'Pending').length;
    document.getElementById('myProgress').textContent = items.filter((c) => c.status === 'In Progress').length;
    document.getElementById('myResolved').textContent = items.filter((c) => c.status === 'Resolved').length;
  }

  async function loadComplaints() {
    const params = new URLSearchParams({ scope: activeScope });
    const search = document.getElementById('searchInput').value.trim();
    const status = document.getElementById('statusFilter').value;
    const category = document.getElementById('categoryFilter').value;
    const priority = document.getElementById('priorityFilter').value;
    const sort = document.getElementById('sortFilter').value;
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (category) params.set('category', category);
    if (priority) params.set('priority', priority);
    if (sort) params.set('sort', sort);

    container.innerHTML = '<div class="empty-state">Loading complaints...</div>';

    try {
      const data = await CivicAPI.request(`/api/complaints?${params.toString()}`);
      const list = data.complaints || [];
      if (list.length === 0) {
        container.innerHTML = `<div class="empty-state">No complaints match your filter criteria.</div>`;
        return;
      }

      container.innerHTML = list.map((c) => {
        const canWithdraw = activeScope === 'mine' && c.status === 'Pending' && c.user_id === user.id;
        return `
          <article class="complaint-card">
            <div class="complaint-top">
              <div>
                <span class="tracking-code">${CivicAPI.escapeHtml(c.tracking_code)}</span>
                <strong style="margin-left: 8px; font-size: 1.04rem;">${CivicAPI.escapeHtml(c.title)}</strong>
              </div>
              <div class="badge-group">
                <span class="priority-badge ${CivicAPI.priorityClass(c.priority)}">${CivicAPI.escapeHtml(c.priority || 'Medium')} Priority</span>
                <span class="status-badge ${CivicAPI.statusClass(c.status)}">${CivicAPI.escapeHtml(c.status)}</span>
              </div>
            </div>
            <div class="complaint-meta">
              <span><strong>Category:</strong> ${CivicAPI.escapeHtml(c.category)}</span>
              <span><strong>Location:</strong> ${CivicAPI.escapeHtml(c.location)}</span>
              <span><strong>Reported:</strong> ${CivicAPI.formatDate(c.created_at)}</span>
              ${activeScope === 'community' ? `<span><strong>By:</strong> ${CivicAPI.escapeHtml(c.reporter_name)} (${CivicAPI.escapeHtml(c.reporter_ward)})</span>` : ''}
            </div>
            <div class="complaint-body-row">
              ${CivicAPI.renderCardPhotos(c)}
              <p style="margin: 0; color: var(--text-muted); font-size: 0.93rem;">${CivicAPI.escapeHtml(c.description)}</p>
            </div>
            ${c.admin_remarks ? `<div style="background: var(--surface-alt); padding: 10px 12px; border-radius: 8px; font-size: 0.88rem;"><strong>Authority Remarks:</strong> ${CivicAPI.escapeHtml(c.admin_remarks)}</div>` : ''}
            <div class="complaint-actions">
              <small style="color: var(--text-muted);">Last updated: ${CivicAPI.formatDate(c.updated_at)}</small>
              <div style="display: flex; gap: 8px;">
                <button type="button" class="btn btn-outline btn-sm track-btn" data-id="${c.id}">Track Timeline</button>
                ${canWithdraw ? `<button type="button" class="btn btn-danger btn-sm delete-btn" data-id="${c.id}">Withdraw</button>` : ''}
              </div>
            </div>
          </article>
        `;
      }).join('');
    } catch (err) {
      container.innerHTML = `<div class="empty-state">${CivicAPI.escapeHtml(err.message)}</div>`;
    }
  }

  // Submit new complaint
  document.getElementById('complaintForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    formAlert.className = 'alert';

    const btn = document.getElementById('submitComplaintBtn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';

    try {
      const payload = {
        category: document.getElementById('issueCategory').value,
        priority: document.getElementById('issuePriority').value,
        title: document.getElementById('issueTitle').value.trim(),
        location: document.getElementById('issueLocation').value.trim(),
        description: document.getElementById('issueDescription').value.trim(),
        photoData: photoBase64
      };

      const res = await CivicAPI.request('/api/complaints', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      e.target.reset();
      clearPhoto();
      locationHint.style.display = 'none';
      locationHint.textContent = '';
      showFormAlert(res.message, 'success');
      CivicAPI.showToast(res.message);
      await Promise.all([refreshMyStats(), loadComplaints()]);
    } catch (err) {
      showFormAlert(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Submit Complaint';
    }
  });

  // Sub-tab switch (Mine vs Community)
  document.querySelectorAll('.sub-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeScope = btn.dataset.scope;
      document.querySelectorAll('.sub-tab').forEach((b) => b.classList.toggle('active', b === btn));
      loadComplaints();
    });
  });

  // Filters
  document.getElementById('searchInput').addEventListener('input', loadComplaints);
  document.getElementById('statusFilter').addEventListener('change', loadComplaints);
  document.getElementById('categoryFilter').addEventListener('change', loadComplaints);
  document.getElementById('priorityFilter').addEventListener('change', loadComplaints);
  document.getElementById('sortFilter').addEventListener('change', loadComplaints);

  // Track timeline & Withdraw click handlers
  container.addEventListener('click', async (e) => {
    const trackBtn = e.target.closest('.track-btn');
    if (trackBtn) {
      const id = trackBtn.dataset.id;
      try {
        const data = await CivicAPI.request(`/api/complaints/${id}`);
        const c = data.complaint;
        const history = data.history || [];
        modalTitle.textContent = `${c.tracking_code} — ${c.title}`;
        modalBody.innerHTML = `
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap;">
            <div class="badge-group">
              <span class="priority-badge ${CivicAPI.priorityClass(c.priority)}">${CivicAPI.escapeHtml(c.priority || 'Medium')} Priority</span>
              <span class="status-badge ${CivicAPI.statusClass(c.status)}">${CivicAPI.escapeHtml(c.status)}</span>
            </div>
            <small style="color: var(--text-muted);">Category: <strong>${CivicAPI.escapeHtml(c.category)}</strong> • Location: <strong>${CivicAPI.escapeHtml(c.location)}</strong></small>
          </div>
          <p style="margin: 8px 0;">${CivicAPI.escapeHtml(c.description)}</p>
          ${CivicAPI.renderModalPhotos(c)}
          <h4 style="margin: 16px 0 8px;">Resolution Timeline</h4>
          <div class="timeline">
            ${history.map((h) => `
              <div class="timeline-item">
                <div><strong>${CivicAPI.escapeHtml(h.new_status)}</strong> <small>• ${CivicAPI.formatDate(h.changed_at)}</small></div>
                <div style="font-size: 0.9rem; color: var(--text-muted);">${CivicAPI.escapeHtml(h.remarks || 'Status updated')}</div>
                <small>Updated by: ${CivicAPI.escapeHtml(h.actor_name)} (${CivicAPI.escapeHtml(h.actor_role)})</small>
              </div>
            `).join('')}
          </div>
        `;
        modal.classList.add('open');
      } catch (err) {
        CivicAPI.showToast(err.message);
      }
      return;
    }

    const delBtn = e.target.closest('.delete-btn');
    if (delBtn) {
      const id = delBtn.dataset.id;
      if (!window.confirm('Withdraw this pending complaint? This cannot be undone.')) return;
      try {
        await CivicAPI.request(`/api/complaints/${id}`, { method: 'DELETE' });
        CivicAPI.showToast('Complaint withdrawn.');
        await Promise.all([refreshMyStats(), loadComplaints()]);
      } catch (err) {
        CivicAPI.showToast(err.message);
      }
    }
  });

  document.getElementById('closeModalBtn').addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });

  await Promise.all([refreshMyStats(), loadComplaints()]);
})();
