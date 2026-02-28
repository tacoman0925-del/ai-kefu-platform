/**
 * admin.js - 后台管理端逻辑
 */

// ========== 知识库管理 ==========

async function loadKnowledgeBases() {
    try {
        const data = await apiRequest('/api/kb');
        renderKnowledgeBases(data.knowledge_bases);
    } catch (err) {
        console.error('加载知识库失败:', err);
    }
}

function renderKnowledgeBases(kbs) {
    const container = document.getElementById('kb-list');
    const iconColors = ['blue', 'orange', 'green', 'purple'];
    const iconTypes = ['ri-book-2-line', 'ri-questionnaire-line', 'ri-code-s-slash-line', 'ri-file-text-line'];
    const statusMap = {
        '已发布': 'published',
        '更新中': 'updating',
        '草稿': 'draft'
    };

    let html = '';
    kbs.forEach((kb, idx) => {
        const colorClass = iconColors[idx % iconColors.length];
        const iconClass = iconTypes[idx % iconTypes.length];
        const statusClass = statusMap[kb.status] || 'published';
        const updatedAt = new Date(kb.updated_at).toLocaleString('zh-CN');

        html += `
            <div class="kb-card" onclick="event.stopPropagation()">
                <div class="kb-card-header">
                    <div class="kb-card-icon ${colorClass}"><i class="${iconClass}"></i></div>
                    <div class="kb-card-title-row">
                        <div class="kb-card-title">
                            ${kb.name}
                            <span class="kb-status ${statusClass}">${kb.status}</span>
                        </div>
                        <div class="kb-card-date">最后更新: ${updatedAt}</div>
                    </div>
                </div>
                <div class="kb-card-desc">${kb.description || '暂无描述'}</div>
                <div class="kb-card-footer">
                    <div class="kb-card-stats">
                        <span><i class="ri-file-text-line"></i> ${kb.doc_count} 文档</span>
                        <span><i class="ri-eye-line"></i> ${formatCount(kb.query_count)} 调用</span>
                    </div>
                    <div class="kb-card-actions">
                        <button class="kb-card-btn" title="编辑" onclick="event.stopPropagation()"><i class="ri-pencil-line"></i></button>
                        <button class="kb-card-btn delete" title="删除" onclick="event.stopPropagation(); deleteKB(${kb.id})"><i class="ri-delete-bin-line"></i></button>
                    </div>
                </div>
            </div>
        `;
    });

    // 创建新知识库卡片
    html += `
        <div class="kb-card-new" onclick="showCreateKbModal()">
            <div class="kb-card-new-icon"><i class="ri-add-line"></i></div>
            <h4>创建新知识库</h4>
            <p>支持拖拽文件直接创建</p>
        </div>
    `;

    container.innerHTML = html;
}

function formatCount(num) {
    if (!num) return '0';
    if (num >= 10000) return (num / 10000).toFixed(1) + '万';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
    return num.toString();
}

// ========== 统计数据 ==========

async function loadStats() {
    try {
        const data = await apiRequest('/api/kb/stats');
        document.getElementById('stat-total-docs').textContent = data.total_docs.toLocaleString();
        document.getElementById('stat-processing').textContent = data.processing;
        document.getElementById('stat-indexed').textContent = data.indexed_docs.toLocaleString();
    } catch (err) {
        console.error('加载统计失败:', err);
    }
}

// ========== 创建知识库 ==========

function showCreateKbModal() {
    document.getElementById('modal-create-kb').style.display = 'flex';
    document.getElementById('kb-name').value = '';
    document.getElementById('kb-desc').value = '';
    document.getElementById('kb-name').focus();
}

function closeCreateKbModal() {
    document.getElementById('modal-create-kb').style.display = 'none';
}

async function createKnowledgeBase() {
    const name = document.getElementById('kb-name').value.trim();
    const desc = document.getElementById('kb-desc').value.trim();

    if (!name) {
        alert('请输入知识库名称');
        return;
    }

    try {
        await apiRequest('/api/kb', {
            method: 'POST',
            body: JSON.stringify({ name, description: desc })
        });
        closeCreateKbModal();
        loadKnowledgeBases();
        loadStats();
    } catch (err) {
        alert('创建失败: ' + err.message);
    }
}

// ========== 删除知识库 ==========

async function deleteKB(id) {
    if (!confirm('确认删除此知识库？相关的所有文档也将被删除。')) return;

    try {
        await apiRequest(`/api/kb/${id}`, { method: 'DELETE' });
        loadKnowledgeBases();
        loadStats();
    } catch (err) {
        alert('删除失败: ' + err.message);
    }
}

// ========== 文档上传 ==========

function showUploadModal() {
    document.getElementById('modal-upload').style.display = 'flex';
    loadKbOptions();
    clearUploadFile();
}

function closeUploadModal() {
    document.getElementById('modal-upload').style.display = 'none';
}

async function loadKbOptions() {
    try {
        const data = await apiRequest('/api/kb');
        const select = document.getElementById('upload-kb-select');
        select.innerHTML = data.knowledge_bases.map(kb =>
            `<option value="${kb.id}">${kb.name}</option>`
        ).join('');
    } catch (err) {
        console.error('加载知识库列表失败:', err);
    }
}

function handleFileSelect() {
    const input = document.getElementById('upload-file');
    if (input.files.length > 0) {
        const file = input.files[0];
        document.getElementById('upload-file-info').style.display = 'flex';
        document.getElementById('upload-file-name').textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
        document.getElementById('upload-zone').style.display = 'none';
    }
}

function handleDrop(e) {
    e.preventDefault();
    const input = document.getElementById('upload-file');
    if (e.dataTransfer.files.length > 0) {
        input.files = e.dataTransfer.files;
        handleFileSelect();
    }
}

function clearUploadFile() {
    document.getElementById('upload-file').value = '';
    document.getElementById('upload-file-info').style.display = 'none';
    document.getElementById('upload-zone').style.display = 'block';
    document.getElementById('upload-progress').style.display = 'none';
}

async function uploadDocument() {
    const kbId = document.getElementById('upload-kb-select').value;
    const fileInput = document.getElementById('upload-file');

    if (!kbId) {
        alert('请先选择或创建一个知识库');
        return;
    }

    if (!fileInput.files.length) {
        alert('请选择要上传的文件');
        return;
    }

    const file = fileInput.files[0];
    const formData = new FormData();
    formData.append('file', file);

    const btn = document.getElementById('btn-upload-confirm');
    const progressDiv = document.getElementById('upload-progress');
    const progressFill = document.getElementById('upload-progress-fill');
    const progressText = document.getElementById('upload-progress-text');

    btn.disabled = true;
    progressDiv.style.display = 'block';
    progressFill.style.width = '30%';
    progressText.textContent = '正在上传文件...';

    try {
        progressFill.style.width = '60%';
        progressText.textContent = '正在提取文本内容...';

        const data = await apiRequest(`/api/kb/${kbId}/upload`, {
            method: 'POST',
            body: formData
        });

        progressFill.style.width = '100%';
        progressText.textContent = '上传成功！';

        setTimeout(() => {
            closeUploadModal();
            loadKnowledgeBases();
            loadStats();
        }, 1000);
    } catch (err) {
        progressText.textContent = '上传失败: ' + err.message;
        progressFill.style.width = '0%';
    } finally {
        btn.disabled = false;
    }
}

// ========== 侧边栏切换 ==========

function switchAdminSection(section) {
    document.querySelectorAll('.sidebar-link').forEach(link => {
        link.classList.toggle('active', link.dataset.section === section);
    });
}
