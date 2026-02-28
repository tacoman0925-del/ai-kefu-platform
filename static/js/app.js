/**
 * app.js - 前端主控制逻辑
 */

// ========== 页面切换 ==========

function showLoginPage() {
    document.getElementById('page-login').style.display = 'block';
    document.getElementById('page-login').classList.add('active');
    document.getElementById('page-app').style.display = 'none';

    // 清空表单
    document.getElementById('login-username').value = '';
    document.getElementById('login-password').value = '';
    document.getElementById('login-error').style.display = 'none';
    document.getElementById('login-success').style.display = 'none';
}

function showAppPage() {
    document.getElementById('page-login').style.display = 'none';
    document.getElementById('page-login').classList.remove('active');
    document.getElementById('page-app').style.display = 'block';

    // 更新用户信息显示
    const user = getUser();
    if (user) {
        document.getElementById('header-username').textContent = user.username;
        document.getElementById('sidebar-username').textContent = user.username;
        document.getElementById('sidebar-email').textContent = user.username + '@platform.ai';
    }

    // 加载数据
    loadKnowledgeBases();
    loadStats();
    loadConversations();
}

// ========== Tab 切换（后台管理端 / 用户端） ==========

function switchTab(tab) {
    // 切换 Tab 按钮
    document.querySelectorAll('.app-tab').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
    });

    // 切换内容
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.toggle('active', content.id === `tab-${tab}`);
    });

    // 如果切换到聊天页，聚焦输入框
    if (tab === 'chat') {
        setTimeout(() => {
            document.getElementById('chat-input').focus();
        }, 100);
    }
}

// ========== 文本框自动调高 ==========

document.addEventListener('DOMContentLoaded', function () {
    const chatInput = document.getElementById('chat-input');
    if (chatInput) {
        chatInput.addEventListener('input', function () {
            this.style.height = 'auto';
            this.style.height = Math.min(this.scrollHeight, 120) + 'px';
        });
    }
});

// ========== 初始化 ==========

(function init() {
    const token = getToken();
    const user = getUser();

    if (token && user) {
        // 验证 Token 是否有效
        apiRequest('/api/auth/me')
            .then(() => showAppPage())
            .catch(() => showLoginPage());
    } else {
        showLoginPage();
    }
})();
