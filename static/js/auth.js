/**
 * auth.js - 用户认证模块
 */

const API_BASE = '';

// ========== Token 管理 ==========

function getToken() {
    return localStorage.getItem('auth_token');
}

function setToken(token) {
    localStorage.setItem('auth_token', token);
}

function removeToken() {
    localStorage.removeItem('auth_token');
}

function getUser() {
    const data = localStorage.getItem('user_data');
    return data ? JSON.parse(data) : null;
}

function setUser(user) {
    localStorage.setItem('user_data', JSON.stringify(user));
}

function removeUser() {
    localStorage.removeItem('user_data');
}

// ========== API 请求封装 ==========

async function apiRequest(url, options = {}) {
    const token = getToken();
    const headers = {
        ...options.headers
    };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    // 如果不是 FormData，设置 Content-Type
    if (!(options.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
    }

    try {
        const resp = await fetch(API_BASE + url, {
            ...options,
            headers
        });
        const data = await resp.json();
        if (!resp.ok) {
            throw new Error(data.error || '请求失败');
        }
        return data;
    } catch (err) {
        if (err.message.includes('Token') || err.message.includes('未登录')) {
            removeToken();
            removeUser();
            showLoginPage();
        }
        throw err;
    }
}

// ========== 登录 ==========

async function handleLogin() {
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value.trim();
    const errorDiv = document.getElementById('login-error');
    const successDiv = document.getElementById('login-success');
    const btn = document.getElementById('btn-login');

    errorDiv.style.display = 'none';
    successDiv.style.display = 'none';

    if (!username || !password) {
        errorDiv.textContent = '请输入用户名和密码';
        errorDiv.style.display = 'block';
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '登录中... <i class="ri-loader-4-line"></i>';

    try {
        const data = await apiRequest('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
        setToken(data.token);
        setUser(data.user);
        successDiv.textContent = '登录成功！';
        successDiv.style.display = 'block';
        setTimeout(() => showAppPage(), 500);
    } catch (err) {
        errorDiv.textContent = err.message;
        errorDiv.style.display = 'block';
    } finally {
        btn.disabled = false;
        btn.innerHTML = '登录 <i class="ri-login-box-line"></i>';
    }
}

// ========== 注册 ==========

async function handleRegister() {
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value.trim();
    const errorDiv = document.getElementById('login-error');
    const successDiv = document.getElementById('login-success');

    errorDiv.style.display = 'none';
    successDiv.style.display = 'none';

    if (!username || !password) {
        errorDiv.textContent = '请输入用户名和密码进行注册';
        errorDiv.style.display = 'block';
        return;
    }

    try {
        const data = await apiRequest('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
        setToken(data.token);
        setUser(data.user);
        successDiv.textContent = '注册成功！正在进入系统...';
        successDiv.style.display = 'block';
        setTimeout(() => showAppPage(), 500);
    } catch (err) {
        errorDiv.textContent = err.message;
        errorDiv.style.display = 'block';
    }
}

// ========== 退出登录 ==========

function handleLogout() {
    removeToken();
    removeUser();
    showLoginPage();
}

// ========== 密码切换 ==========

function togglePassword(inputId, btn) {
    const input = document.getElementById(inputId);
    const icon = btn.querySelector('i');
    if (input.type === 'password') {
        input.type = 'text';
        icon.className = 'ri-eye-line';
    } else {
        input.type = 'password';
        icon.className = 'ri-eye-off-line';
    }
}
