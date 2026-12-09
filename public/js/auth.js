(async function initAuthPage() {
  const existingUser = await CivicAPI.getCurrentUser();
  if (existingUser) {
    window.location.href = existingUser.role === 'admin' ? '/admin.html' : '/dashboard.html';
    return;
  }

  const alertBox = document.getElementById('authAlert');
  const tabBtns = document.querySelectorAll('.tab-btn');
  CivicAPI.initPasswordToggles();
  const forms = {
    'resident-login': document.getElementById('residentLoginForm'),
    'admin-login': document.getElementById('adminLoginForm'),
    register: document.getElementById('registerForm')
  };

  function showAlert(message, type = 'error') {
    alertBox.textContent = message;
    alertBox.className = `alert show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
  }

  function clearAlert() {
    alertBox.className = 'alert';
    alertBox.textContent = '';
  }

  function activateTab(tabKey) {
    clearAlert();
    tabBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabKey);
    });
    Object.entries(forms).forEach(([key, form]) => {
      form.style.display = key === tabKey ? 'grid' : 'none';
    });
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });

  const params = new URLSearchParams(window.location.search);
  const initialTab = params.get('tab');
  if (initialTab && forms[initialTab]) {
    activateTab(initialTab);
  }

  // Resident Login
  forms['resident-login'].addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();
    try {
      const email = document.getElementById('resEmail').value.trim();
      const password = document.getElementById('resPassword').value;
      await CivicAPI.request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, role: 'resident' })
      });
      window.location.href = '/dashboard.html';
    } catch (err) {
      showAlert(err.message);
    }
  });

  // Admin Login
  forms['admin-login'].addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();
    try {
      const email = document.getElementById('adminEmail').value.trim();
      const password = document.getElementById('adminPassword').value;
      await CivicAPI.request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, role: 'admin' })
      });
      window.location.href = '/admin.html';
    } catch (err) {
      showAlert(err.message);
    }
  });

  const regPasswordInput = document.getElementById('regPassword');
  const regPasswordCount = document.getElementById('regPasswordCount');

  regPasswordInput.addEventListener('input', () => {
    const val = regPasswordInput.value;
    if (val.length > 8) {
      regPasswordInput.value = val.slice(0, 8);
      regPasswordCount.textContent = '8 / 8 characters (limit reached)';
      regPasswordCount.style.color = 'var(--danger)';
      showAlert('Password limit crossed! Maximum 8 characters allowed.');
      window.alert('Password limit crossed! Maximum 8 characters allowed.');
      return;
    }
    regPasswordCount.textContent = `${val.length} / 8 characters`;
    regPasswordCount.style.color = 'var(--text-muted)';
    clearAlert();
  });

  // Register Resident
  forms.register.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();
    try {
      const password = regPasswordInput.value;
      if (password.length < 6) {
        showAlert('Password must be at least 6 characters.');
        return;
      }
      if (password.length > 8) {
        showAlert('Password limit crossed! Maximum 8 characters allowed.');
        window.alert('Password limit crossed! Maximum 8 characters allowed.');
        return;
      }
      const payload = {
        full_name: document.getElementById('regName').value.trim(),
        email: document.getElementById('regEmail').value.trim(),
        phone: document.getElementById('regPhone').value.trim(),
        ward_area: document.getElementById('regWard').value.trim(),
        password
      };
      await CivicAPI.request('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      window.location.href = '/dashboard.html';
    } catch (err) {
      showAlert(err.message);
    }
  });

  // Demo Credential Fillers
  document.getElementById('fillResidentDemo').addEventListener('click', () => {
    activateTab('resident-login');
    document.getElementById('resEmail').value = 'resident@civicconnect.in';
    document.getElementById('resPassword').value = 'Resident@123';
  });

  document.getElementById('fillAdminDemo').addEventListener('click', () => {
    activateTab('admin-login');
    document.getElementById('adminEmail').value = 'admin@civicconnect.in';
    document.getElementById('adminPassword').value = 'Admin@123';
  });
})();
