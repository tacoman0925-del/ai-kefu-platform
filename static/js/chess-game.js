(function () {
'use strict';

// ── Constants ────────────────────────────────────────────────────────────────

const ROWS = 10, COLS = 9;

// positive = red, negative = black
// 1=King 2=Advisor 3=Elephant 4=Horse 5=Chariot 6=Cannon 7=Pawn
const PCHAR = {
  '1':'帅','-1':'将',
  '2':'仕', '-2':'士',
  '3':'相','-3':'象',
  '4':'马','-4':'马',
  '5':'車','-5':'车',
  '6':'炮','-6':'炮',
  '7':'兵','-7':'卒',
};

const PVAL = { 1:10000, 2:200, 3:200, 4:400, 5:900, 6:450, 7:100 };

// positional bonus tables (red perspective, row 9=red baseline)
// indexed [row][col]
const POS_TABLE = {
  7: [ // pawn (兵)
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
    [2,0,4,0,4,0,4,0,2],
    [2,0,4,0,4,0,4,0,2],
    [4,4,8,6,6,6,8,4,4],
    [8,8,10,8,8,8,10,8,8],
    [8,8,10,8,8,8,10,8,8],
    [0,0,0,0,0,0,0,0,0],
  ],
  5: [ // chariot (車)
    [14,14,12,18,16,18,12,14,14],
    [16,20,18,24,26,24,18,20,16],
    [12,12,12,18,18,18,12,12,12],
    [12,18,16,22,22,22,16,18,12],
    [12,14,12,18,18,18,12,14,12],
    [12,16,14,20,20,20,14,16,12],
    [6,10,8,14,14,14,8,10,6],
    [6,8,6,14,12,14,6,8,6],
    [6,6,6,14,12,14,6,6,6],
    [0,0,2,6,6,6,2,0,0],
  ],
  4: [ // horse (马)
    [4,8,16,12,4,12,16,8,4],
    [4,10,28,16,8,16,28,10,4],
    [12,14,16,20,18,20,16,14,12],
    [8,24,18,24,20,24,18,24,8],
    [6,16,14,18,16,18,14,16,6],
    [4,12,16,14,12,14,16,12,4],
    [4,6,10,8,6,8,10,6,4],
    [0,4,6,4,2,4,6,4,0],
    [0,2,4,4,0,4,4,2,0],
    [0,0,0,0,0,0,0,0,0],
  ],
};

const INIT_BOARD = [
  [-5,-4,-3,-2,-1,-2,-3,-4,-5],
  [ 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [ 0,-6, 0, 0, 0, 0, 0,-6, 0],
  [-7, 0,-7, 0,-7, 0,-7, 0,-7],
  [ 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [ 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [ 7, 0, 7, 0, 7, 0, 7, 0, 7],
  [ 0, 6, 0, 0, 0, 0, 0, 6, 0],
  [ 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [ 5, 4, 3, 2, 1, 2, 3, 4, 5],
];

// ── Game Logic ────────────────────────────────────────────────────────────────

class ChessGame {
  constructor() { this.reset(); }

  reset() {
    this.board    = INIT_BOARD.map(r => r.slice());
    this.turn     = 1;   // 1=red, -1=black
    this.selected = null;
    this.hints    = [];
    this.gameOver = false;
    this.winner   = null;
    this.history  = [];
    this.lastMove = null;
    this.redCap   = [];  // captured by red
    this.blackCap = [];  // captured by black
  }

  friend(p, side) { return side === 1 ? p > 0 : p < 0; }
  enemy(p, side)  { return side === 1 ? p < 0 : p > 0; }
  inBounds(r,c)   { return r>=0&&r<ROWS&&c>=0&&c<COLS; }
  palace(r,c,s)   { return s===1 ? (r>=7&&r<=9&&c>=3&&c<=5) : (r>=0&&r<=2&&c>=3&&c<=5); }
  ownHalf(r,s)    { return s===1 ? r>=5 : r<=4; }
  crossedRiver(r,s){ return s===1 ? r<=4 : r>=5; }

  rawMoves(r, c, board) {
    const p = board[r][c];
    if (!p) return [];
    const s = p > 0 ? 1 : -1;
    const a = Math.abs(p);
    const mv = [];

    if (a === 1) {
      for (const [dr,dc] of [[0,1],[0,-1],[1,0],[-1,0]]) {
        const [nr,nc] = [r+dr, c+dc];
        if (this.inBounds(nr,nc) && this.palace(nr,nc,s) && !this.friend(board[nr][nc],s))
          mv.push([nr,nc]);
      }
    } else if (a === 2) {
      for (const [dr,dc] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
        const [nr,nc] = [r+dr, c+dc];
        if (this.inBounds(nr,nc) && this.palace(nr,nc,s) && !this.friend(board[nr][nc],s))
          mv.push([nr,nc]);
      }
    } else if (a === 3) {
      for (const [dr,dc] of [[2,2],[2,-2],[-2,2],[-2,-2]]) {
        const [nr,nc] = [r+dr, c+dc];
        const [br,bc] = [r+dr/2, c+dc/2];
        if (!this.inBounds(nr,nc)) continue;
        if (this.ownHalf(nr,-s)) continue;  // can't cross river
        if (board[br][bc]) continue;         // elephant foot blocked
        if (!this.friend(board[nr][nc],s)) mv.push([nr,nc]);
      }
    } else if (a === 4) {
      for (const [[br,bc],[dr,dc]] of [
        [[-1,0],[-2,1]],[[-1,0],[-2,-1]],
        [[1,0],[2,1]],  [[1,0],[2,-1]],
        [[0,1],[1,2]],  [[0,1],[-1,2]],
        [[0,-1],[1,-2]],[[0,-1],[-1,-2]]
      ]) {
        const [bl,bk] = [r+br, c+bc];
        if (!this.inBounds(bl,bk) || board[bl][bk]) continue;
        const [nr,nc] = [r+dr, c+dc];
        if (this.inBounds(nr,nc) && !this.friend(board[nr][nc],s)) mv.push([nr,nc]);
      }
    } else if (a === 5) {
      for (const [dr,dc] of [[0,1],[0,-1],[1,0],[-1,0]]) {
        let [nr,nc] = [r+dr, c+dc];
        while (this.inBounds(nr,nc)) {
          if (!board[nr][nc]) { mv.push([nr,nc]); }
          else { if (this.enemy(board[nr][nc],s)) mv.push([nr,nc]); break; }
          nr+=dr; nc+=dc;
        }
      }
    } else if (a === 6) {
      for (const [dr,dc] of [[0,1],[0,-1],[1,0],[-1,0]]) {
        let [nr,nc] = [r+dr, c+dc], jumped = false;
        while (this.inBounds(nr,nc)) {
          if (!jumped) {
            if (!board[nr][nc]) mv.push([nr,nc]);
            else jumped = true;
          } else {
            if (board[nr][nc]) { if (this.enemy(board[nr][nc],s)) mv.push([nr,nc]); break; }
          }
          nr+=dr; nc+=dc;
        }
      }
    } else if (a === 7) {
      const fwd = s === 1 ? -1 : 1;
      const dirs = [[fwd,0]];
      if (this.crossedRiver(r,s)) dirs.push([0,1],[0,-1]);
      for (const [dr,dc] of dirs) {
        const [nr,nc] = [r+dr, c+dc];
        if (this.inBounds(nr,nc) && !this.friend(board[nr][nc],s)) mv.push([nr,nc]);
      }
    }
    return mv;
  }

  findKing(side, board) {
    const k = side; // 1 or -1
    for (let r=0;r<ROWS;r++) for (let c=0;c<COLS;c++) if (board[r][c]===k) return [r,c];
    return null;
  }

  inCheck(side, board) {
    const kp = this.findKing(side, board);
    if (!kp) return true;
    const [kr,kc] = kp;
    const opp = -side;

    for (let r=0;r<ROWS;r++) {
      for (let c=0;c<COLS;c++) {
        const p = board[r][c];
        if (!p || (opp===1 ? p<0 : p>0)) continue;
        const ms = this.rawMoves(r,c,board);
        if (ms.some(([mr,mc])=>mr===kr&&mc===kc)) return true;
      }
    }
    // Flying general
    const ok = this.findKing(opp, board);
    if (ok && ok[1]===kc) {
      const [okr] = ok;
      let clear = true;
      const [lo,hi] = okr<kr ? [okr,kr] : [kr,okr];
      for (let i=lo+1;i<hi;i++) if (board[i][kc]) { clear=false; break; }
      if (clear) return true;
    }
    return false;
  }

  legalMoves(r, c, board) {
    board = board || this.board;
    const p = board[r][c];
    if (!p) return [];
    const s = p>0?1:-1;
    return this.rawMoves(r,c,board).filter(([tr,tc]) => {
      const nb = board.map(row=>row.slice());
      nb[tr][tc] = nb[r][c]; nb[r][c] = 0;
      return !this.inCheck(s,nb);
    });
  }

  allMoves(side, board) {
    const ms = [];
    for (let r=0;r<ROWS;r++) for (let c=0;c<COLS;c++) {
      const p = board[r][c];
      if (side===1 ? p>0 : p<0) {
        for (const [tr,tc] of this.legalMoves(r,c,board)) ms.push([r,c,tr,tc]);
      }
    }
    return ms;
  }

  applyMove(fr,fc,tr,tc,board) {
    const nb = board.map(r=>r.slice());
    nb[tr][tc] = nb[fr][fc]; nb[fr][fc] = 0;
    return nb;
  }

  doMove(fr,fc,tr,tc) {
    this.history.push({
      board: this.board.map(r=>r.slice()),
      turn: this.turn,
      lastMove: this.lastMove,
      redCap: this.redCap.slice(),
      blackCap: this.blackCap.slice(),
    });
    const cap = this.board[tr][tc];
    if (cap) {
      if (this.turn===1) this.redCap.push(cap);
      else this.blackCap.push(cap);
    }
    this.board = this.applyMove(fr,fc,tr,tc,this.board);
    this.lastMove = [fr,fc,tr,tc];
    if (Math.abs(cap)===1) { this.gameOver=true; this.winner=this.turn; }
    else {
      // Check if opponent has any moves (checkmate / stalemate)
      const opp = -this.turn;
      if (!this.allMoves(opp,this.board).length) {
        this.gameOver=true;
        this.winner = this.inCheck(opp,this.board) ? this.turn : 0; // 0=stalemate
      }
    }
    this.turn = -this.turn;
    this.selected = null; this.hints = [];
  }

  undo() {
    if (!this.history.length) return;
    const h = this.history.pop();
    this.board=h.board; this.turn=h.turn; this.lastMove=h.lastMove;
    this.redCap=h.redCap; this.blackCap=h.blackCap;
    this.gameOver=false; this.winner=null;
    this.selected=null; this.hints=[];
  }

  // ── AI ──────────────────────────────────────────────────────────────────────

  evaluate(board) {
    let score = 0;
    for (let r=0;r<ROWS;r++) for (let c=0;c<COLS;c++) {
      const p = board[r][c];
      if (!p) continue;
      const a = Math.abs(p);
      let v = PVAL[a];
      // positional bonus
      if (POS_TABLE[a]) {
        const tr = p>0 ? r : (9-r);  // flip for black
        const tc = p>0 ? c : (8-c);
        v += (POS_TABLE[a][tr]?.[tc] || 0);
      }
      score += p>0 ? v : -v;
    }
    return score;
  }

  minimax(board, depth, alpha, beta, maxing) {
    if (depth===0) return this.evaluate(board);
    const side = maxing?1:-1;
    const moves = this.allMoves(side, board);
    if (!moves.length) return maxing ? -8000 : 8000;

    // Sort: captures first
    moves.sort((a,b) => {
      const av = Math.abs(board[a[2]][a[3]]);
      const bv = Math.abs(board[b[2]][b[3]]);
      return bv-av;
    });

    if (maxing) {
      let best=-Infinity;
      for (const [fr,fc,tr,tc] of moves) {
        const cap = board[tr][tc];
        if (Math.abs(cap)===1) return 9999;
        const nb = this.applyMove(fr,fc,tr,tc,board);
        const s = this.minimax(nb,depth-1,alpha,beta,false);
        if (s>best) best=s;
        if (s>alpha) alpha=s;
        if (beta<=alpha) break;
      }
      return best;
    } else {
      let best=Infinity;
      for (const [fr,fc,tr,tc] of moves) {
        const cap = board[tr][tc];
        if (Math.abs(cap)===1) return -9999;
        const nb = this.applyMove(fr,fc,tr,tc,board);
        const s = this.minimax(nb,depth-1,alpha,beta,true);
        if (s<best) best=s;
        if (s<beta) beta=s;
        if (beta<=alpha) break;
      }
      return best;
    }
  }

  bestMove(side, depth) {
    const moves = this.allMoves(side, this.board);
    if (!moves.length) return null;
    // Shuffle for variety among equal moves
    for (let i=moves.length-1;i>0;i--) {
      const j=Math.floor(Math.random()*(i+1));
      [moves[i],moves[j]]=[moves[j],moves[i]];
    }
    // Captures first
    moves.sort((a,b)=>{
      const av=Math.abs(this.board[a[2]][a[3]]);
      const bv=Math.abs(this.board[b[2]][b[3]]);
      return bv-av;
    });

    let best=null, bestS = side===1?-Infinity:Infinity;
    for (const [fr,fc,tr,tc] of moves) {
      const cap=this.board[tr][tc];
      if (Math.abs(cap)===1) return [fr,fc,tr,tc];
      const nb=this.applyMove(fr,fc,tr,tc,this.board);
      const s=this.minimax(nb,depth-1,-Infinity,Infinity,side===-1);
      if (side===1 ? s>bestS : s<bestS) { bestS=s; best=[fr,fc,tr,tc]; }
    }
    return best;
  }
}

// ── Renderer ──────────────────────────────────────────────────────────────────

class Renderer {
  constructor(game) {
    this.game    = game;
    this.canvas  = document.getElementById('chess-board');
    this.ctx     = this.canvas.getContext('2d');
    this.pCont   = document.getElementById('piece-container');
    this.overlay = document.getElementById('board-overlay');
    this.mode    = 'pvc';  // 'pvp' | 'pvc'
    this.busy    = false;
    this.aiDepth = 3;

    this._resize();
    this._bind();
    this.draw();
  }

  _resize() {
    const cont = document.getElementById('board-container');
    const maxW = Math.min(cont.parentElement.clientWidth - 24, 420);
    this.pad  = Math.round(maxW * 0.075);
    this.cell = Math.round((maxW - this.pad*2) / 8);
    this.bW   = this.cell*8 + this.pad*2;
    this.bH   = this.cell*9 + this.pad*2;
    this.canvas.width  = this.bW;
    this.canvas.height = this.bH;
    for (const el of [this.canvas, this.pCont, this.overlay]) {
      el.style.width  = this.bW+'px';
      el.style.height = this.bH+'px';
    }
  }

  xy(r,c) { return [this.pad+c*this.cell, this.pad+r*this.cell]; }

  cell2rc(x,y) {
    const c=Math.round((x-this.pad)/this.cell);
    const r=Math.round((y-this.pad)/this.cell);
    return (r<0||r>=ROWS||c<0||c>=COLS) ? null : [r,c];
  }

  drawBoard() {
    const {ctx,bW,bH,pad,cell} = this;
    // background
    ctx.fillStyle='#e8c97a';
    ctx.fillRect(0,0,bW,bH);
    // wood grain effect
    ctx.fillStyle='rgba(160,90,20,0.06)';
    for(let i=0;i<bH;i+=4){ctx.fillRect(0,i,bW,2);}

    // outer border
    ctx.strokeStyle='#5a2d00';
    ctx.lineWidth=3;
    ctx.strokeRect(pad,pad,cell*8,cell*9);

    // grid
    ctx.strokeStyle='#5a2d00';
    ctx.lineWidth=1;
    for(let r=0;r<ROWS;r++){
      const y=pad+r*cell;
      ctx.beginPath(); ctx.moveTo(pad,y); ctx.lineTo(pad+cell*8,y); ctx.stroke();
    }
    for(let c=0;c<COLS;c++){
      const x=pad+c*cell;
      if(c===0||c===8){
        ctx.beginPath(); ctx.moveTo(x,pad); ctx.lineTo(x,pad+cell*9); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(x,pad);      ctx.lineTo(x,pad+cell*4); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x,pad+cell*5); ctx.lineTo(x,pad+cell*9); ctx.stroke();
      }
    }

    // palace diagonals
    ctx.strokeStyle='#5a2d00'; ctx.lineWidth=1;
    const drawX = (r1,c1,r2,c2) => {
      const [x1,y1]=this.xy(r1,c1), [x2,y2]=this.xy(r2,c2);
      ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x2,y1); ctx.lineTo(x1,y2); ctx.stroke();
    };
    drawX(0,3,2,5);
    drawX(7,3,9,5);

    // cannon / pawn markers
    const markPos = (r,c) => {
      const [x,y]=this.xy(r,c), t=Math.round(cell*0.12);
      ctx.strokeStyle='#5a2d00'; ctx.lineWidth=1.5;
      for(const [sx,sy,ex,ey] of [
        [x-t*3,y-t,x-t,y-t],[x-t,y-t*3,x-t,y-t],
        [x+t*3,y-t,x+t,y-t],[x+t,y-t*3,x+t,y-t],
        [x-t*3,y+t,x-t,y+t],[x-t,y+t*3,x-t,y+t],
        [x+t*3,y+t,x+t,y+t],[x+t,y+t*3,x+t,y+t],
      ]) { ctx.beginPath(); ctx.moveTo(sx,sy); ctx.lineTo(ex,ey); ctx.stroke(); }
    };
    // cannon positions
    markPos(2,1); markPos(2,7); markPos(7,1); markPos(7,7);
    // pawn positions (only side ones)
    for(const [r,cols] of [[3,[2,4,6]],[6,[2,4,6]]]) cols.forEach(c=>markPos(r,c));

    // River text
    ctx.fillStyle='#5a2d00';
    const fs=Math.round(cell*0.48);
    ctx.font=`bold ${fs}px serif`;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    const ry=pad+cell*4.5;
    ctx.fillText('楚  河', pad+cell*2.2, ry);
    ctx.fillText('汉  界', pad+cell*5.8, ry);
  }

  drawPieces() {
    const {game,pCont,cell} = this;
    pCont.innerHTML='';
    const r = Math.round(cell*0.44);
    const d = r*2;

    for(let row=0;row<ROWS;row++) for(let col=0;col<COLS;col++) {
      const p=game.board[row][col];
      if(!p) continue;
      const [x,y]=this.xy(row,col);
      const isRed=p>0;
      const isSel=game.selected&&game.selected[0]===row&&game.selected[1]===col;
      const lm=game.lastMove;
      const isFrom=lm&&lm[0]===row&&lm[1]===col;
      const isTo  =lm&&lm[2]===row&&lm[3]===col;

      const div=document.createElement('div');
      div.className='chess-piece '+(isRed?'red':'black')
        +(isSel?' selected':'')
        +(isFrom?' last-from':'')
        +(isTo  ?' last-to':'');
      div.style.cssText=`width:${d}px;height:${d}px;left:${x-r}px;top:${y-r}px;font-size:${Math.round(r*1.05)}px`;
      div.textContent=PCHAR[String(p)]||'?';
      pCont.appendChild(div);
    }

    // Hints
    for(const [tr,tc] of game.hints) {
      const [x,y]=this.xy(tr,tc);
      const isCapture=!!game.board[tr][tc];
      const dot=document.createElement('div');
      dot.className='move-hint '+(isCapture?'capture':'empty');
      const hr=isCapture?r:Math.round(r*0.36);
      dot.style.cssText=`width:${hr*2}px;height:${hr*2}px;left:${x-hr}px;top:${y-hr}px`;
      pCont.appendChild(dot);
    }
  }

  draw() {
    this.drawBoard();
    this.drawPieces();
    this._updateStatus();
  }

  _updateStatus() {
    const el=document.getElementById('game-status');
    if(this.game.gameOver) {
      if(this.game.winner===0) el.textContent='和棋！';
      else el.textContent=(this.game.winner===1?'红方':'黑方')+'胜利！';
      el.className='status-over';
      this._showModal();
    } else {
      const side=this.game.turn===1?'红方':'黑方';
      const chk=this.game.inCheck(this.game.turn,this.game.board);
      el.textContent=side+'走棋'+(chk?' 【将军!】':'');
      el.className=this.game.turn===1?'status-red':'status-black';
    }
  }

  _showModal() {
    const m=document.getElementById('game-over-modal');
    const h=document.getElementById('modal-title');
    const p=document.getElementById('modal-body');
    if(this.game.winner===0){h.textContent='和局';p.textContent='双方无子可动，和棋！';}
    else{
      const w=this.game.winner===1?'红方':'黑方';
      h.textContent=`${w}获胜 🎉`;
      p.textContent=`${w}棋高一筹，赢得本局！`;
    }
    m.classList.add('show');
  }

  _handleTap(x,y) {
    const g=this.game;
    if(g.gameOver||this.busy) return;
    if(this.mode==='pvc'&&g.turn===-1) return;

    const rc=this.cell2rc(x,y);
    if(!rc) return;
    const [row,col]=rc;

    if(g.selected) {
      const [sr,sc]=g.selected;
      if(g.hints.some(([tr,tc])=>tr===row&&tc===col)) {
        g.doMove(sr,sc,row,col);
        this.draw();
        if(this.mode==='pvc'&&!g.gameOver) this._triggerAI();
        return;
      }
      const p=g.board[row][col];
      if(p && (g.turn===1?p>0:p<0)) {
        g.selected=[row,col];
        g.hints=g.legalMoves(row,col);
        this.draw(); return;
      }
      g.selected=null; g.hints=[]; this.draw();
    } else {
      const p=g.board[row][col];
      if(p && (g.turn===1?p>0:p<0)) {
        g.selected=[row,col];
        g.hints=g.legalMoves(row,col);
        this.draw();
      }
    }
  }

  _triggerAI() {
    this.busy=true;
    const ind=document.getElementById('thinking-indicator');
    ind.style.display='block';
    setTimeout(()=>{
      const mv=this.game.bestMove(-1,this.aiDepth);
      if(mv) this.game.doMove(...mv);
      this.busy=false;
      ind.style.display='none';
      this.draw();
    },80);
  }

  _bind() {
    const ov=this.overlay;
    const getXY=(e)=>{
      const rect=ov.getBoundingClientRect();
      if(e.changedTouches){
        return [e.changedTouches[0].clientX-rect.left, e.changedTouches[0].clientY-rect.top];
      }
      return [e.clientX-rect.left, e.clientY-rect.top];
    };
    ov.addEventListener('click',e=>this._handleTap(...getXY(e)));
    ov.addEventListener('touchend',e=>{e.preventDefault();this._handleTap(...getXY(e));},{passive:false});

    document.getElementById('btn-new').addEventListener('click',()=>{
      document.getElementById('game-over-modal').classList.remove('show');
      this.game.reset(); this.draw();
    });
    document.getElementById('btn-undo').addEventListener('click',()=>{
      if(this.busy) return;
      if(this.mode==='pvc'){ this.game.undo(); this.game.undo(); }
      else this.game.undo();
      this.draw();
    });
    document.getElementById('btn-mode').addEventListener('click',()=>{
      this.mode = this.mode==='pvp'?'pvc':'pvp';
      const btn=document.getElementById('btn-mode');
      btn.textContent=this.mode==='pvp'?'双人对战':'人机对战';
      btn.classList.toggle('active', this.mode==='pvc');
      this.game.reset();
      document.getElementById('game-over-modal').classList.remove('show');
      this.draw();
    });
    document.getElementById('modal-new-btn').addEventListener('click',()=>{
      document.getElementById('game-over-modal').classList.remove('show');
      this.game.reset(); this.draw();
    });
    document.getElementById('rules-toggle').addEventListener('click',()=>{
      document.getElementById('rules-panel').classList.toggle('show');
    });
    window.addEventListener('resize',()=>{ this._resize(); this.draw(); });
  }
}

// ── Init ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded',()=>{
  const g=new ChessGame();
  const r=new Renderer(g);
  window._chess={game:g,renderer:r};
});

})();
