import os
import json
import time
import hashlib
import requests
from datetime import datetime
from functools import wraps

from flask import Flask, request, jsonify, send_from_directory, render_template
from flask_cors import CORS
from werkzeug.utils import secure_filename

from config import Config
from models import db, User, KnowledgeBase, Document, Conversation, Message

app = Flask(__name__)
app.config.from_object(Config)
CORS(app, resources={r"/api/*": {"origins": "*"}}, supports_credentials=True)
db.init_app(app)

# 创建上传目录
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
os.makedirs(os.path.join(os.path.dirname(app.config['SQLALCHEMY_DATABASE_URI'].replace('sqlite:///', '')), ''), exist_ok=True)

ALLOWED_EXTENSIONS = {'pdf', 'docx', 'doc'}

# ========== 辅助函数 ==========

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def generate_token(user_id):
    """生成简单的认证 Token"""
    raw = f"{user_id}-{app.config['SECRET_KEY']}-{int(time.time() // 3600)}"
    token_hash = hashlib.sha256(raw.encode()).hexdigest()
    return f"{user_id}:{token_hash}"


def verify_token(token):
    """验证 Token 并返回用户ID"""
    try:
        parts = token.split(':')
        if len(parts) != 2:
            return None
        user_id = int(parts[0])
        # 验证 token 是否有效（允许当前小时和前一个小时的 token）
        for offset in [0, -1]:
            raw = f"{user_id}-{app.config['SECRET_KEY']}-{int(time.time() // 3600) + offset}"
            expected = hashlib.sha256(raw.encode()).hexdigest()
            if parts[1] == expected:
                return user_id
        return None
    except Exception:
        return None


def login_required(f):
    """登录验证装饰器"""
    @wraps(f)
    def decorated(*args, **kwargs):
        token = request.headers.get('Authorization', '').replace('Bearer ', '')
        if not token:
            return jsonify({'error': '未登录'}), 401
        user_id = verify_token(token)
        if not user_id:
            return jsonify({'error': 'Token 已失效，请重新登录'}), 401
        user = User.query.get(user_id)
        if not user:
            return jsonify({'error': '用户不存在'}), 401
        request.current_user = user
        return f(*args, **kwargs)
    return decorated


def extract_text_from_pdf(filepath):
    """从 PDF 文件中提取文本"""
    try:
        from PyPDF2 import PdfReader
        reader = PdfReader(filepath)
        text = ''
        for page in reader.pages:
            page_text = page.extract_text()
            if page_text:
                text += page_text + '\n'
        return text.strip()
    except Exception as e:
        print(f"PDF 提取失败: {e}")
        return ''


def extract_text_from_docx(filepath):
    """从 Word 文件中提取文本（增强版：支持文本框、表格等非标准布局）"""
    text = ''

    # 方法1：python-docx 提取段落 + 表格
    try:
        from docx import Document as DocxDocument
        doc = DocxDocument(filepath)
        # 提取段落
        for para in doc.paragraphs:
            if para.text.strip():
                text += para.text + '\n'
        # 提取表格内容
        for table in doc.tables:
            for row in table.rows:
                row_text = []
                for cell in row.cells:
                    if cell.text.strip():
                        row_text.append(cell.text.strip())
                if row_text:
                    text += ' | '.join(row_text) + '\n'
    except Exception as e:
        print(f"python-docx 提取失败: {e}")

    # 方法2：如果 python-docx 没有提取到内容，用 zipfile 直接解析 XML
    if len(text.strip()) < 10:
        try:
            import zipfile
            import xml.etree.ElementTree as ET
            with zipfile.ZipFile(filepath) as z:
                xml_text_parts = []
                # 解析所有包含文本的 XML 文件
                for xml_file in z.namelist():
                    if xml_file.startswith('word/') and xml_file.endswith('.xml'):
                        xml_content = z.read(xml_file)
                        root = ET.fromstring(xml_content)
                        ns_w = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
                        # 提取所有 w:p（段落）中的文本
                        for p_elem in root.iter(f'{ns_w}p'):
                            para_texts = []
                            for t_elem in p_elem.iter(f'{ns_w}t'):
                                if t_elem.text:
                                    para_texts.append(t_elem.text)
                            if para_texts:
                                xml_text_parts.append(''.join(para_texts))
                text = '\n'.join(xml_text_parts)
                print(f"XML 直接提取成功，提取到 {len(text)} 字符")
        except Exception as e:
            print(f"ZIP/XML 提取失败: {e}")

    return text.strip()



def search_knowledge_base(query, top_k=3):
    """在知识库中搜索相关内容（改进版：支持中文关键词检索）"""
    all_docs = Document.query.all()
    if not all_docs:
        return []

    results = []
    query_lower = query.lower()

    # 提取中文关键词：按标点和空格拆分，再提取2-6字的子串作为关键词
    import re
    # 分割出有意义的词组
    segments = re.split(r'[，。？！、；：""''（）\s,.\?!;:\'\"\(\)\[\]\{\}]+', query_lower)
    segments = [s.strip() for s in segments if len(s.strip()) >= 2]

    # 生成 n-gram 关键词（2-8字符长度）
    keywords = set()
    for seg in segments:
        keywords.add(seg)
        for n in range(2, min(len(seg) + 1, 9)):
            for i in range(len(seg) - n + 1):
                kw = seg[i:i+n]
                if len(kw) >= 2:
                    keywords.add(kw)

    # 英文单词也加入
    eng_words = re.findall(r'[a-zA-Z]{2,}', query_lower)
    for w in eng_words:
        keywords.add(w.lower())

    for doc in all_docs:
        if not doc.content or len(doc.content.strip()) < 5:
            continue

        content_lower = doc.content.lower()
        score = 0
        matched_keywords = []

        for kw in keywords:
            count = content_lower.count(kw)
            if count > 0:
                # 越长的关键词权重越高
                score += count * len(kw) * len(kw)
                matched_keywords.append(kw)

        # 哪怕分数为0，也给有内容的文档一个基础分（确保知识库内容能被检索到）
        if score == 0 and len(doc.content.strip()) > 20:
            score = 1  # 基础分，让大模型自行判断相关性

        if score > 0:
            # 获取最相关的段落
            # 用多种分隔符切分段落
            paragraphs = re.split(r'\n+|\r\n+|\r+', doc.content)
            paragraphs = [p.strip() for p in paragraphs if len(p.strip()) >= 10]

            best_paras = []
            for para in paragraphs:
                para_lower = para.lower()
                para_score = 0
                for kw in matched_keywords:
                    if kw in para_lower:
                        para_score += len(kw) * len(kw)
                best_paras.append((para_score, para))

            # 按分数排序取前3个最相关的段落
            best_paras.sort(key=lambda x: x[0], reverse=True)
            relevant_text = '\n'.join([p[1] for p in best_paras[:3]])

            # 如果没有找到好的段落，直接取前面的内容
            if not relevant_text:
                relevant_text = doc.content[:800]

            kb = KnowledgeBase.query.get(doc.knowledge_base_id)
            kb_name = kb.name if kb else '未知知识库'
            results.append({
                'score': score,
                'content': relevant_text[:800],
                'doc_name': doc.original_name,
                'kb_name': kb_name,
                'kb_id': doc.knowledge_base_id
            })

    # 按分数排序，返回 top_k 个
    results.sort(key=lambda x: x['score'], reverse=True)
    return results[:top_k]


def call_zhipu_api(messages):
    """调用智谱大模型 API"""
    headers = {
        'Content-Type': 'application/json',
        'Authorization': f'Bearer {app.config["ZHIPU_API_KEY"]}'
    }
    payload = {
        'model': app.config['ZHIPU_MODEL'],
        'messages': messages,
        'temperature': 0.7,
        'max_tokens': 2048
    }
    try:
        resp = requests.post(app.config['ZHIPU_API_URL'], headers=headers, json=payload, timeout=60)
        resp.raise_for_status()
        data = resp.json()
        return data['choices'][0]['message']['content']
    except Exception as e:
        print(f"智谱 API 调用失败: {e}")
        return f"抱歉，AI 服务暂时不可用，请稍后再试。（错误信息：{str(e)}）"


# ========== 认证 API ==========

@app.route('/api/auth/register', methods=['POST'])
def register():
    data = request.get_json()
    username = data.get('username', '').strip()
    password = data.get('password', '').strip()

    if not username or not password:
        return jsonify({'error': '用户名和密码不能为空'}), 400
    if len(username) < 2:
        return jsonify({'error': '用户名至少2个字符'}), 400
    if len(password) < 4:
        return jsonify({'error': '密码至少4个字符'}), 400
    if User.query.filter_by(username=username).first():
        return jsonify({'error': '用户名已存在'}), 400

    user = User(username=username)
    user.set_password(password)
    db.session.add(user)
    db.session.commit()

    token = generate_token(user.id)
    return jsonify({'message': '注册成功', 'token': token, 'user': user.to_dict()}), 201


@app.route('/api/auth/login', methods=['POST'])
def login():
    data = request.get_json()
    username = data.get('username', '').strip()
    password = data.get('password', '').strip()

    if not username or not password:
        return jsonify({'error': '用户名和密码不能为空'}), 400

    user = User.query.filter_by(username=username).first()
    if not user or not user.check_password(password):
        return jsonify({'error': '用户名或密码错误'}), 401

    token = generate_token(user.id)
    return jsonify({'message': '登录成功', 'token': token, 'user': user.to_dict()})


@app.route('/api/auth/me', methods=['GET'])
@login_required
def get_me():
    return jsonify({'user': request.current_user.to_dict()})


# ========== 知识库 API ==========

@app.route('/api/kb', methods=['GET'])
@login_required
def get_knowledge_bases():
    kbs = KnowledgeBase.query.order_by(KnowledgeBase.updated_at.desc()).all()
    return jsonify({'knowledge_bases': [kb.to_dict() for kb in kbs]})


@app.route('/api/kb', methods=['POST'])
@login_required
def create_knowledge_base():
    data = request.get_json()
    name = data.get('name', '').strip()
    description = data.get('description', '').strip()
    icon = data.get('icon', 'book')

    if not name:
        return jsonify({'error': '知识库名称不能为空'}), 400

    kb = KnowledgeBase(name=name, description=description, icon=icon)
    db.session.add(kb)
    db.session.commit()
    return jsonify({'message': '创建成功', 'knowledge_base': kb.to_dict()}), 201


@app.route('/api/kb/<int:kb_id>', methods=['PUT'])
@login_required
def update_knowledge_base(kb_id):
    kb = KnowledgeBase.query.get_or_404(kb_id)
    data = request.get_json()
    if 'name' in data:
        kb.name = data['name'].strip()
    if 'description' in data:
        kb.description = data['description'].strip()
    if 'icon' in data:
        kb.icon = data['icon']
    if 'status' in data:
        kb.status = data['status']
    kb.updated_at = datetime.utcnow()
    db.session.commit()
    return jsonify({'message': '更新成功', 'knowledge_base': kb.to_dict()})


@app.route('/api/kb/<int:kb_id>', methods=['DELETE'])
@login_required
def delete_knowledge_base(kb_id):
    kb = KnowledgeBase.query.get_or_404(kb_id)
    db.session.delete(kb)
    db.session.commit()
    return jsonify({'message': '删除成功'})


@app.route('/api/kb/stats', methods=['GET'])
@login_required
def get_kb_stats():
    total_docs = Document.query.count()
    total_kbs = KnowledgeBase.query.count()
    indexed_docs = Document.query.filter(Document.content != '').count()
    return jsonify({
        'total_docs': total_docs,
        'total_kbs': total_kbs,
        'indexed_docs': indexed_docs,
        'processing': max(0, total_docs - indexed_docs)
    })


# ========== 文档 API ==========

@app.route('/api/kb/<int:kb_id>/upload', methods=['POST'])
@login_required
def upload_document(kb_id):
    kb = KnowledgeBase.query.get_or_404(kb_id)

    if 'file' not in request.files:
        return jsonify({'error': '没有上传文件'}), 400

    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': '未选择文件'}), 400

    if not allowed_file(file.filename):
        return jsonify({'error': '不支持的文件格式，仅支持 PDF、DOCX'}), 400

    original_name = file.filename
    ext = original_name.rsplit('.', 1)[1].lower()
    filename = f"{int(time.time())}_{secure_filename(original_name)}"
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    file.save(filepath)

    # 提取文本
    content = ''
    if ext == 'pdf':
        content = extract_text_from_pdf(filepath)
    elif ext in ('docx', 'doc'):
        content = extract_text_from_docx(filepath)

    file_size = os.path.getsize(filepath)

    doc = Document(
        knowledge_base_id=kb_id,
        filename=filename,
        original_name=original_name,
        content=content,
        file_type=ext,
        file_size=file_size
    )
    db.session.add(doc)

    # 更新知识库文档计数
    kb.doc_count = Document.query.filter_by(knowledge_base_id=kb_id).count() + 1
    kb.updated_at = datetime.utcnow()
    db.session.commit()

    return jsonify({'message': '上传成功', 'document': doc.to_dict()}), 201


@app.route('/api/kb/<int:kb_id>/documents', methods=['GET'])
@login_required
def get_documents(kb_id):
    KnowledgeBase.query.get_or_404(kb_id)
    docs = Document.query.filter_by(knowledge_base_id=kb_id).order_by(Document.created_at.desc()).all()
    return jsonify({'documents': [d.to_dict() for d in docs]})


@app.route('/api/documents/<int:doc_id>', methods=['DELETE'])
@login_required
def delete_document(doc_id):
    doc = Document.query.get_or_404(doc_id)
    kb = KnowledgeBase.query.get(doc.knowledge_base_id)

    # 删除文件
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], doc.filename)
    if os.path.exists(filepath):
        os.remove(filepath)

    db.session.delete(doc)
    if kb:
        kb.doc_count = max(0, Document.query.filter_by(knowledge_base_id=kb.id).count() - 1)
    db.session.commit()
    return jsonify({'message': '删除成功'})


# ========== 对话 API ==========

@app.route('/api/conversations', methods=['GET'])
@login_required
def get_conversations():
    convs = Conversation.query.filter_by(user_id=request.current_user.id) \
        .order_by(Conversation.updated_at.desc()).all()
    return jsonify({'conversations': [c.to_dict() for c in convs]})


@app.route('/api/conversations', methods=['POST'])
@login_required
def create_conversation():
    data = request.get_json() or {}
    title = data.get('title', '新对话')
    conv = Conversation(user_id=request.current_user.id, title=title)
    db.session.add(conv)
    db.session.commit()
    return jsonify({'message': '创建成功', 'conversation': conv.to_dict()}), 201


@app.route('/api/conversations/<int:conv_id>', methods=['DELETE'])
@login_required
def delete_conversation(conv_id):
    conv = Conversation.query.get_or_404(conv_id)
    if conv.user_id != request.current_user.id:
        return jsonify({'error': '无权操作'}), 403
    db.session.delete(conv)
    db.session.commit()
    return jsonify({'message': '删除成功'})


@app.route('/api/conversations/<int:conv_id>/messages', methods=['GET'])
@login_required
def get_messages(conv_id):
    conv = Conversation.query.get_or_404(conv_id)
    if conv.user_id != request.current_user.id:
        return jsonify({'error': '无权访问'}), 403
    msgs = Message.query.filter_by(conversation_id=conv_id).order_by(Message.created_at).all()
    return jsonify({'messages': [m.to_dict() for m in msgs]})


@app.route('/api/conversations/<int:conv_id>/messages', methods=['POST'])
@login_required
def send_message(conv_id):
    conv = Conversation.query.get_or_404(conv_id)
    if conv.user_id != request.current_user.id:
        return jsonify({'error': '无权操作'}), 403

    data = request.get_json()
    content = data.get('content', '').strip()
    if not content:
        return jsonify({'error': '消息不能为空'}), 400

    # 保存用户消息
    user_msg = Message(conversation_id=conv_id, role='user', content=content)
    db.session.add(user_msg)

    # 更新对话标题（如果是第一条消息）
    msg_count = Message.query.filter_by(conversation_id=conv_id).count()
    if msg_count == 0:
        conv.title = content[:30] + ('...' if len(content) > 30 else '')

    # 搜索知识库
    kb_results = search_knowledge_base(content)
    source_kb = ''

    # 获取对话历史（最近6条，无论是否有知识库结果都需要）
    recent_msgs = Message.query.filter_by(conversation_id=conv_id) \
        .order_by(Message.created_at.desc()).limit(6).all()
    recent_msgs.reverse()

    # 构建 AI 消息
    if kb_results:
        context = '\n\n'.join([
            f"【来源：{r['kb_name']} - {r['doc_name']}】\n{r['content']}"
            for r in kb_results
        ])
        messages = [
            {'role': 'system', 'content': (
                '你是一个智能客服助手。你必须严格基于以下提供的知识库参考资料来回答用户的问题。'
                '回答要求：\n'
                '1. 必须使用中文简体回答\n'
                '2. 优先且主要基于知识库中的参考资料来回答，不要忽略参考资料的内容\n'
                '3. 在回答中明确引用参考资料中的具体信息\n'
                '4. 如果参考资料能回答用户问题，就用参考资料的内容来回答，不要自行编造\n'
                '5. 只有在参考资料完全无法回答时，才可以用你自己的知识补充，并说明这不是来自知识库的内容\n'
                '6. 回答要专业、准确、友好\n\n'
                f'以下是从知识库中检索到的参考资料：\n\n{context}'
            )}
        ]
        # 添加对话历史
        for msg in recent_msgs:
            messages.append({'role': msg.role, 'content': msg.content})
        messages.append({'role': 'user', 'content': content})
        source_kb = kb_results[0]['kb_name']

        # 更新知识库调用次数
        for r in kb_results:
            kb = KnowledgeBase.query.get(r['kb_id'])
            if kb:
                kb.query_count = (kb.query_count or 0) + 1
    else:
        messages = [
            {'role': 'system', 'content': '你是一个智能客服助手，请用中文简体回答用户的问题。回答要专业、准确、友好。当前知识库中没有找到相关参考资料，请基于你的知识回答。'}
        ]
        for msg in recent_msgs:
            messages.append({'role': msg.role, 'content': msg.content})
        messages.append({'role': 'user', 'content': content})

    # 调用智谱 API
    ai_reply = call_zhipu_api(messages)

    # 保存 AI 回复
    ai_msg = Message(
        conversation_id=conv_id,
        role='assistant',
        content=ai_reply,
        source_kb=source_kb
    )
    db.session.add(ai_msg)
    conv.updated_at = datetime.utcnow()
    db.session.commit()

    return jsonify({
        'user_message': user_msg.to_dict(),
        'ai_message': ai_msg.to_dict()
    })


# ========== 页面路由 ==========

@app.route('/')
def index():
    return render_template('index.html')


@app.route('/chess')
def chess():
    return render_template('chess.html')


# ========== 初始化 ==========

with app.app_context():
    db.create_all()
    # 确保有一个管理员账号
    admin = User.query.filter_by(username='admin').first()
    if not admin:
        admin = User(username='admin', role='admin')
        admin.set_password('admin123')
        db.session.add(admin)
        db.session.commit()


if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)
