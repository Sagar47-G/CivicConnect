window.CivicAPI = {
  async request(url, options = {}) {
    const config = {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      ...options
    };

    const res = await fetch(url, config);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  },

  async getCurrentUser() {
    try {
      const data = await this.request('/api/auth/me');
      return data.user || null;
    } catch {
      return null;
    }
  },

  async logout() {
    await this.request('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login.html';
  },

  escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  formatDate(sqliteDatetime) {
    if (!sqliteDatetime) return '';
    const normalized = String(sqliteDatetime).includes('T')
      ? sqliteDatetime
      : `${sqliteDatetime.replace(' ', 'T')}Z`;
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) return sqliteDatetime;
    return date.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  },

  statusClass(status) {
    return `status-${String(status || 'Pending').replace(/\s+/g, '-')}`;
  },

  priorityClass(priority) {
    return `priority-${String(priority || 'Medium').replace(/\s+/g, '-')}`;
  },

  showToast(message) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 3200);
  },

  readImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve(null);
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        return reject(new Error('Please upload a PNG, JPG, or WEBP photograph.'));
      }
      if (file.size > 5 * 1024 * 1024) {
        return reject(new Error('Photograph must be smaller than 5 MB.'));
      }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read the selected image file.'));
      reader.readAsDataURL(file);
    });
  },

  renderCardPhotos(c) {
    if (!c.photo_path && !c.resolution_photo_path) return '';
    if (c.photo_path && c.resolution_photo_path) {
      return `
        <div class="proof-thumbs">
          <div class="proof-thumb-item">
            <small>Before (Reported)</small>
            <img src="${this.escapeHtml(c.photo_path)}" alt="Before repair photo" class="complaint-thumb">
          </div>
          <div class="proof-thumb-item">
            <small style="color: var(--resolved-text);">After (Resolved)</small>
            <img src="${this.escapeHtml(c.resolution_photo_path)}" alt="Resolution proof photo" class="complaint-thumb">
          </div>
        </div>
      `;
    }
    if (c.resolution_photo_path) {
      return `
        <div class="proof-thumb-item">
          <small style="color: var(--resolved-text);">Resolution Proof</small>
          <img src="${this.escapeHtml(c.resolution_photo_path)}" alt="Resolution proof photo" class="complaint-thumb">
        </div>
      `;
    }
    return `<img src="${this.escapeHtml(c.photo_path)}" alt="Issue photo" class="complaint-thumb">`;
  },

  renderModalPhotos(c) {
    if (!c.photo_path && !c.resolution_photo_path) return '';
    if (c.photo_path && c.resolution_photo_path) {
      return `
        <div class="before-after-grid">
          <div class="proof-box">
            <div class="proof-box-label">Before (Resident Report)</div>
            <img src="${this.escapeHtml(c.photo_path)}" alt="Reported issue photo">
          </div>
          <div class="proof-box after">
            <div class="proof-box-label">After (Admin Resolution Proof)</div>
            <img src="${this.escapeHtml(c.resolution_photo_path)}" alt="Resolved issue proof photo">
          </div>
        </div>
      `;
    }
    if (c.resolution_photo_path) {
      return `
        <div class="proof-box after" style="margin: 12px 0;">
          <div class="proof-box-label">Admin Resolution Proof</div>
          <img src="${this.escapeHtml(c.resolution_photo_path)}" alt="Resolved issue proof photo">
        </div>
      `;
    }
    return `<img src="${this.escapeHtml(c.photo_path)}" alt="Uploaded complaint photo" class="modal-photo">`;
  },

  initPasswordToggles(root = document) {
    root.querySelectorAll('.toggle-pw-btn').forEach((btn) => {
      if (btn.dataset.bound === '1') return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.target);
        if (!input) return;
        const showing = input.type === 'text';
        input.type = showing ? 'password' : 'text';
        btn.textContent = showing ? 'Show' : 'Hide';
        btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      });
    });
  },

  initChangePasswordButton(selector) {
    const trigger = document.querySelector(selector);
    if (!trigger) return;

    let backdrop = document.getElementById('changePasswordModal');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'changePasswordModal';
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `
        <div class="modal" style="max-width: 440px;">
          <div class="modal-header">
            <h3>Change Password</h3>
            <button type="button" class="modal-close" id="closeChangePwBtn" aria-label="Close">&times;</button>
          </div>
          <div id="changePwAlert" class="alert"></div>
          <form id="changePwForm" class="form-grid">
            <div class="form-group">
              <label for="cpCurrent">Current Password</label>
              <div class="password-wrap">
                <input type="password" id="cpCurrent" class="form-control" required>
                <button type="button" class="toggle-pw-btn" data-target="cpCurrent">Show</button>
              </div>
            </div>
            <div class="form-group">
              <label for="cpNew">New Password (6–8 characters max)</label>
              <div class="password-wrap">
                <input type="password" id="cpNew" class="form-control" minlength="6" placeholder="6 to 8 characters" required>
                <button type="button" class="toggle-pw-btn" data-target="cpNew">Show</button>
              </div>
              <small id="cpNewCount" style="color: var(--text-muted); font-size: 0.8rem;">0 / 8 characters</small>
            </div>
            <div class="form-group">
              <label for="cpConfirm">Confirm New Password</label>
              <div class="password-wrap">
                <input type="password" id="cpConfirm" class="form-control" minlength="6" placeholder="Re-enter new password" required>
                <button type="button" class="toggle-pw-btn" data-target="cpConfirm">Show</button>
              </div>
            </div>
            <button type="submit" class="btn btn-primary" id="saveChangePwBtn">Update Password</button>
          </form>
        </div>
      `;
      document.body.appendChild(backdrop);
      this.initPasswordToggles(backdrop);

      const alertEl = document.getElementById('changePwAlert');
      const cpNew = document.getElementById('cpNew');
      const cpCount = document.getElementById('cpNewCount');
      const form = document.getElementById('changePwForm');

      const showPwAlert = (msg, type = 'error') => {
        alertEl.textContent = msg;
        alertEl.className = `alert show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
      };

      cpNew.addEventListener('input', () => {
        if (cpNew.value.length > 8) {
          cpNew.value = cpNew.value.slice(0, 8);
          cpCount.textContent = '8 / 8 characters (limit reached)';
          cpCount.style.color = 'var(--danger)';
          showPwAlert('Password limit crossed! Maximum 8 characters allowed.');
          window.alert('Password limit crossed! Maximum 8 characters allowed.');
          return;
        }
        cpCount.textContent = `${cpNew.value.length} / 8 characters`;
        cpCount.style.color = 'var(--text-muted)';
        alertEl.className = 'alert';
      });

      const closeModal = () => {
        backdrop.classList.remove('open');
        form.reset();
        cpCount.textContent = '0 / 8 characters';
        cpCount.style.color = 'var(--text-muted)';
        alertEl.className = 'alert';
      };

      document.getElementById('closeChangePwBtn').addEventListener('click', closeModal);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal();
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        alertEl.className = 'alert';
        const current_password = document.getElementById('cpCurrent').value;
        const new_password = cpNew.value;
        const confirm_password = document.getElementById('cpConfirm').value;

        if (new_password.length < 6 || new_password.length > 8) {
          showPwAlert('New password must be between 6 and 8 characters.');
          return;
        }
        if (new_password !== confirm_password) {
          showPwAlert('New password and confirmation do not match.');
          return;
        }

        const btn = document.getElementById('saveChangePwBtn');
        btn.disabled = true;
        btn.textContent = 'Updating...';
        try {
          const res = await this.request('/api/auth/change-password', {
            method: 'POST',
            body: JSON.stringify({ current_password, new_password })
          });
          closeModal();
          this.showToast(res.message);
        } catch (err) {
          showPwAlert(err.message, 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Update Password';
        }
      });
    }

    trigger.addEventListener('click', () => {
      backdrop.classList.add('open');
    });
  }
};
