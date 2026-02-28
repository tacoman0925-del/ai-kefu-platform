/**
 * chat.js - 用户端对话逻辑
 */

let currentConversationId = null;
let isSending = false;

// ========== 对话管理 ==========

async function loadConversations() {
    try {
        const data = await apiRequest('/api/conversations');
        renderConversationList(data.conversations);
    } catch (err) {
        console.error('加载对话列表失败:', err);
    }
}

function renderConversationList(conversations) {
    const container = document.getElementById('conv-list');

    if (conversations.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:30px 10px; color:var(--text-muted); font-size:13px;">
                <i class="ri-chat-3-line" style="font-size:32px; display:block; margin-bottom:8px;"></i>
                暂无对话记录<br>点击上方按钮开启新对话
            </div>
        `;
        return;
    }

    // 按时间分组
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    let html = '';
    let lastGroup = '';

    conversations.forEach(conv => {
        const convDate = new Date(conv.updated_at);
        let group = '';
        if (convDate >= today) {
            group = '今天';
        } else if (convDate >= yesterday) {
            group = '昨天';
        } else {
            group = '更早之前';
        }

        if (group !== lastGroup) {
            if (group === '更早之前') {
                html += `<div class="conv-section-label" style="margin-top:12px;">${group}</div>`;
            }
            lastGroup = group;
        }

        const isActive = conv.id === currentConversationId;
        const timeStr = convDate.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

        html += `
            <div class="conv-item ${isActive ? 'active' : ''}" onclick="selectConversation(${conv.id})" data-conv-id="${conv.id}">
                <div class="conv-item-icon">
                    <i class="${isActive ? 'ri-chat-smile-2-fill' : 'ri-chat-3-line'}"></i>
                </div>
                <div class="conv-item-info">
                    <div class="conv-item-title">${conv.title}</div>
                    <div class="conv-item-time">${timeStr}</div>
                </div>
                <button class="conv-item-delete" onclick="event.stopPropagation(); deleteConversation(${conv.id})" title="删除">
                    <i class="ri-delete-bin-line"></i>
                </button>
            </div>
        `;
    });

    container.innerHTML = html;
}

// ========== 创建新对话 ==========

async function createNewConversation() {
    try {
        const data = await apiRequest('/api/conversations', {
            method: 'POST',
            body: JSON.stringify({ title: '新对话' })
        });
        currentConversationId = data.conversation.id;
        loadConversations();
        clearChatMessages();
        document.getElementById('chat-title').textContent = '新对话';
        document.getElementById('chat-input').focus();
    } catch (err) {
        alert('创建对话失败: ' + err.message);
    }
}

// ========== 选择对话 ==========

async function selectConversation(convId) {
    currentConversationId = convId;

    // 高亮选中
    document.querySelectorAll('.conv-item').forEach(item => {
        item.classList.toggle('active', Number(item.dataset.convId) === convId);
    });

    // 加载消息
    try {
        const data = await apiRequest(`/api/conversations/${convId}/messages`);
        renderMessages(data.messages);

        // 更新标题
        const convItems = document.querySelectorAll('.conv-item');
        convItems.forEach(item => {
            if (Number(item.dataset.convId) === convId) {
                const title = item.querySelector('.conv-item-title').textContent;
                document.getElementById('chat-title').textContent = title;
            }
        });
    } catch (err) {
        console.error('加载消息失败:', err);
    }
}

// ========== 删除对话 ==========

async function deleteConversation(convId) {
    if (!confirm('确认删除此对话？')) return;

    try {
        await apiRequest(`/api/conversations/${convId}`, { method: 'DELETE' });
        if (currentConversationId === convId) {
            currentConversationId = null;
            clearChatMessages();
        }
        loadConversations();
    } catch (err) {
        alert('删除失败: ' + err.message);
    }
}

// ========== 渲染消息 ==========

function renderMessages(messages) {
    const container = document.getElementById('chat-messages');

    if (messages.length === 0) {
        container.innerHTML = `
            <div class="chat-welcome">
                <div class="welcome-icon"><i class="ri-robot-2-line"></i></div>
                <h3>欢迎使用 AI 智能客服</h3>
                <p>我可以帮您解答各类问题，请输入您的问题开始对话。</p>
            </div>
        `;
        return;
    }

    container.innerHTML = messages.map(msg => createMessageHTML(msg)).join('');
    scrollToBottom();
}

function createMessageHTML(msg) {
    const time = new Date(msg.created_at).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit'
    });
    const senderName = msg.role === 'assistant' ? 'AI Assistant' : 'You';
    const avatarIcon = msg.role === 'assistant' ? 'ri-robot-2-line' : 'ri-user-line';

    let sourceHtml = '';
    if (msg.source_kb) {
        sourceHtml = `
            <div class="message-source">
                <i class="ri-book-2-line"></i>
                来源于知识库: ${msg.source_kb}
            </div>
        `;
    }

    let actionsHtml = '';
    if (msg.role === 'assistant') {
        actionsHtml = `
            <div class="message-actions">
                <button title="点赞"><i class="ri-thumb-up-line"></i></button>
                <button title="踩"><i class="ri-thumb-down-line"></i></button>
                <button title="复制" onclick="copyMessage(this)"><i class="ri-file-copy-line"></i></button>
            </div>
        `;
    }

    // 将内容中的换行符转换为 <br>，将列表格式转换
    let content = msg.content
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br>');

    return `
        <div class="message ${msg.role}">
            <div class="message-avatar"><i class="${avatarIcon}"></i></div>
            <div class="message-body">
                <div class="message-header">
                    <span class="message-sender">${senderName}</span>
                    <span class="message-time">${time}</span>
                </div>
                <div class="message-content">${content}</div>
                ${sourceHtml}
                ${actionsHtml}
            </div>
        </div>
    `;
}

function clearChatMessages() {
    document.getElementById('chat-messages').innerHTML = `
        <div class="chat-welcome">
            <div class="welcome-icon"><i class="ri-robot-2-line"></i></div>
            <h3>欢迎使用 AI 智能客服</h3>
            <p>我可以帮您解答各类问题，请输入您的问题开始对话。</p>
        </div>
    `;
}

// ========== 发送消息 ==========

async function sendChatMessage() {
    if (isSending) return;

    const input = document.getElementById('chat-input');
    const content = input.value.trim();
    if (!content) return;

    // 如果没有当前对话，先创建一个
    if (!currentConversationId) {
        try {
            const data = await apiRequest('/api/conversations', {
                method: 'POST',
                body: JSON.stringify({ title: content.substring(0, 30) })
            });
            currentConversationId = data.conversation.id;
            loadConversations();
        } catch (err) {
            alert('创建对话失败: ' + err.message);
            return;
        }
    }

    isSending = true;
    input.value = '';
    input.style.height = 'auto';

    const sendBtn = document.getElementById('btn-send');
    sendBtn.disabled = true;

    // 清除欢迎消息
    const welcome = document.querySelector('.chat-welcome');
    if (welcome) welcome.remove();

    // 显示用户消息
    const container = document.getElementById('chat-messages');
    const userMsgHtml = createMessageHTML({
        role: 'user',
        content: content,
        created_at: new Date().toISOString(),
        source_kb: ''
    });
    container.insertAdjacentHTML('beforeend', userMsgHtml);

    // 显示加载动画
    const loadingId = 'loading-' + Date.now();
    container.insertAdjacentHTML('beforeend', `
        <div class="message assistant" id="${loadingId}">
            <div class="message-avatar"><i class="ri-robot-2-line"></i></div>
            <div class="message-body">
                <div class="message-header">
                    <span class="message-sender">AI Assistant</span>
                    <span class="message-time">刚刚</span>
                </div>
                <div class="typing-indicator">
                    <div class="typing-dot"></div>
                    <div class="typing-dot"></div>
                    <div class="typing-dot"></div>
                </div>
            </div>
        </div>
    `);
    scrollToBottom();

    try {
        const data = await apiRequest(`/api/conversations/${currentConversationId}/messages`, {
            method: 'POST',
            body: JSON.stringify({ content })
        });

        // 移除加载动画，显示 AI 回复
        const loadingElement = document.getElementById(loadingId);
        if (loadingElement) {
            loadingElement.outerHTML = createMessageHTML(data.ai_message);
        }

        // 刷新对话列表（更新标题和时间）
        loadConversations();
        scrollToBottom();
    } catch (err) {
        const loadingElement = document.getElementById(loadingId);
        if (loadingElement) {
            loadingElement.outerHTML = createMessageHTML({
                role: 'assistant',
                content: '抱歉，回复失败：' + err.message,
                created_at: new Date().toISOString(),
                source_kb: ''
            });
        }
    } finally {
        isSending = false;
        sendBtn.disabled = false;
    }
}

// ========== 辅助函数 ==========

function scrollToBottom() {
    const container = document.getElementById('chat-messages');
    setTimeout(() => {
        container.scrollTop = container.scrollHeight;
    }, 50);
}

function copyMessage(btn) {
    const content = btn.closest('.message-body').querySelector('.message-content').textContent;
    navigator.clipboard.writeText(content).then(() => {
        btn.innerHTML = '<i class="ri-check-line"></i>';
        setTimeout(() => {
            btn.innerHTML = '<i class="ri-file-copy-line"></i>';
        }, 2000);
    });
}

// ========== 聊天附件上传 ==========

async function handleChatAttachment(input) {
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    const allowedTypes = ['pdf', 'docx', 'doc'];
    const ext = file.name.split('.').pop().toLowerCase();

    if (!allowedTypes.includes(ext)) {
        alert('不支持的文件格式，仅支持 PDF、DOCX 格式');
        input.value = '';
        return;
    }

    // 获取知识库列表
    let kbs;
    try {
        const data = await apiRequest('/api/kb');
        kbs = data.knowledge_bases;
    } catch (err) {
        alert('获取知识库列表失败: ' + err.message);
        input.value = '';
        return;
    }

    if (kbs.length === 0) {
        alert('请先在后台管理端创建一个知识库，然后再上传文档');
        input.value = '';
        return;
    }

    // 如果只有一个知识库直接上传，多个的话让用户选择
    let targetKbId = kbs[0].id;
    if (kbs.length > 1) {
        const options = kbs.map((kb, i) => `${i + 1}. ${kb.name}`).join('\n');
        const choice = prompt(`请选择要上传到的知识库（输入序号）：\n${options}`, '1');
        if (!choice) {
            input.value = '';
            return;
        }
        const idx = parseInt(choice) - 1;
        if (idx >= 0 && idx < kbs.length) {
            targetKbId = kbs[idx].id;
        }
    }

    // 在聊天区域显示上传中的提示
    const container = document.getElementById('chat-messages');
    const welcome = document.querySelector('.chat-welcome');
    if (welcome) welcome.remove();

    const uploadMsgId = 'upload-' + Date.now();
    container.insertAdjacentHTML('beforeend', `
        <div class="message assistant" id="${uploadMsgId}">
            <div class="message-avatar"><i class="ri-robot-2-line"></i></div>
            <div class="message-body">
                <div class="message-header">
                    <span class="message-sender">AI Assistant</span>
                    <span class="message-time">刚刚</span>
                </div>
                <div class="message-content">
                    <i class="ri-upload-2-line"></i> 正在上传文件 <strong>${file.name}</strong> 到知识库...
                </div>
            </div>
        </div>
    `);
    scrollToBottom();

    // 执行上传
    const formData = new FormData();
    formData.append('file', file);

    try {
        await apiRequest(`/api/kb/${targetKbId}/upload`, {
            method: 'POST',
            body: formData
        });

        const targetKb = kbs.find(kb => kb.id === targetKbId);
        const kbName = targetKb ? targetKb.name : '知识库';

        const el = document.getElementById(uploadMsgId);
        if (el) {
            el.querySelector('.message-content').innerHTML =
                `<i class="ri-check-line" style="color:var(--success)"></i> 文件 <strong>${file.name}</strong> 已成功上传到「${kbName}」知识库！现在您可以针对该文档的内容进行提问。`;
        }
    } catch (err) {
        const el = document.getElementById(uploadMsgId);
        if (el) {
            el.querySelector('.message-content').innerHTML =
                `<i class="ri-error-warning-line" style="color:var(--danger)"></i> 文件上传失败：${err.message}`;
        }
    }

    input.value = '';
}

