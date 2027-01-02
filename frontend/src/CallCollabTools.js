import React, { useState, useEffect, useRef, useCallback } from 'react';
import socket from './socket';
import { IcoX, IcoDownload, IcoTrash, IcoPlus, IcoCheck } from './Icons';

const BRUSH_COLOURS = ['#2dd4bf', '#f8fafc', '#fbbf24', '#fb7185', '#60a5fa', '#a78bfa'];

export function SharedWhiteboard({ callId, onClose }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef(null);
  const [colour, setColour] = useState(BRUSH_COLOURS[0]);
  const [size, setSize] = useState(3);
  const [eraser, setEraser] = useState(false);

  const drawSegment = useCallback((x0, y0, x1, y1, strokeColour, lineWidth) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.strokeStyle = strokeColour;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x0 * canvas.width, y0 * canvas.height);
    ctx.lineTo(x1 * canvas.width, y1 * canvas.height);
    ctx.stroke();
    ctx.restore();
  }, []);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0f141d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  useEffect(() => {
    clearCanvas();
  }, [clearCanvas]);

  useEffect(() => {
    if (!callId) return undefined;
    const offDraw = socket.on('CALL_WHITEBOARD_DRAW', (d) => {
      if (d?.callId !== callId) return;
      drawSegment(d.x0, d.y0, d.x1, d.y1, d.colour || '#2dd4bf', d.size || 3);
    });
    const offClear = socket.on('CALL_WHITEBOARD_CLEAR', (d) => {
      if (d?.callId !== callId) return;
      clearCanvas();
    });
    return () => {
      offDraw();
      offClear();
    };
  }, [callId, drawSegment, clearCanvas]);

  const getNormPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handleStart = (e) => {
    drawingRef.current = true;
    lastPtRef.current = getNormPoint(e);
  };

  const handleMove = (e) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    if (e.cancelable) e.preventDefault();
    const pt = getNormPoint(e);
    const strokeColour = eraser ? '#0f141d' : colour;
    const strokeSize = eraser ? Math.max(14, size * 4) : size;
    drawSegment(lastPtRef.current.x, lastPtRef.current.y, pt.x, pt.y, strokeColour, strokeSize);
    if (callId) {
      socket.send({
        type: 'CALL_WHITEBOARD_DRAW',
        callId,
        x0: lastPtRef.current.x,
        y0: lastPtRef.current.y,
        x1: pt.x,
        y1: pt.y,
        colour: strokeColour,
        size: strokeSize,
      });
    }
    lastPtRef.current = pt;
  };

  const handleEnd = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleClear = () => {
    clearCanvas();
    if (callId) socket.send({ type: 'CALL_WHITEBOARD_CLEAR', callId });
  };

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `krcc-whiteboard-${Date.now()}.png`;
    a.click();
  };

  return (
    <div className="gc-collab-panel" onClick={(e) => e.stopPropagation()}>
      <div className="gc-collab-hdr">
        <strong>Shared Whiteboard</strong>
        <div className="gc-collab-tools">
          {BRUSH_COLOURS.map((c) => (
            <button
              key={c}
              type="button"
              className={`gc-wb-dot ${!eraser && colour === c ? 'active' : ''}`}
              style={{ background: c }}
              onClick={() => { setEraser(false); setColour(c); }}
              title="Pen colour"
            />
          ))}
          <button
            type="button"
            className={`gc-wb-pill ${eraser ? 'active' : ''}`}
            onClick={() => setEraser((v) => !v)}
          >
            Eraser
          </button>
          <select
            className="gc-wb-size"
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            aria-label="Brush size"
          >
            <option value={2}>Thin</option>
            <option value={4}>Medium</option>
            <option value={7}>Thick</option>
          </select>
          <button type="button" className="gc-wb-icon" onClick={handleDownload} title="Save PNG">
            <IcoDownload size={14} />
          </button>
          <button type="button" className="gc-wb-icon" onClick={handleClear} title="Clear board">
            <IcoTrash size={14} />
          </button>
          <button type="button" className="gc-wb-icon" onClick={onClose} title="Close whiteboard">
            <IcoX size={15} />
          </button>
        </div>
      </div>
      <div className="gc-wb-canvas-wrap">
        <canvas
          ref={canvasRef}
          width={960}
          height={520}
          className="gc-wb-canvas"
          onMouseDown={handleStart}
          onMouseMove={handleMove}
          onMouseUp={handleEnd}
          onMouseLeave={handleEnd}
          onTouchStart={handleStart}
          onTouchMove={handleMove}
          onTouchEnd={handleEnd}
        />
      </div>
    </div>
  );
}

export function CallPollsPanel({ callId, myUsername, polls, setPolls, onClose }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [showNew, setShowNew] = useState(polls.length === 0);

  const handleCreate = (e) => {
    e.preventDefault();
    const q = question.trim();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!q || cleanOpts.length < 2) return;
    const poll = {
      id: `poll-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      question: q,
      options: cleanOpts.map((text, idx) => ({ id: String(idx), text })),
      votes: {}, // username -> optionId
      createdBy: myUsername,
      closed: false,
      createdAt: Date.now(),
    };
    if (callId) {
      socket.send({ type: 'CALL_POLL_CREATE', callId, poll });
    } else {
      setPolls((prev) => [poll, ...prev]);
    }
    setQuestion('');
    setOptions(['', '']);
    setShowNew(false);
  };

  const handleVote = (pollId, optionId) => {
    if (!callId) return;
    socket.send({ type: 'CALL_POLL_VOTE', callId, pollId, optionId });
  };

  const handleClosePoll = (pollId) => {
    if (!callId) return;
    socket.send({ type: 'CALL_POLL_CLOSE', callId, pollId });
  };

  return (
    <div className="gc-collab-panel gc-polls-panel" onClick={(e) => e.stopPropagation()}>
      <div className="gc-collab-hdr">
        <strong>Live Call Polls ({polls.length})</strong>
        <div className="gc-collab-tools">
          <button type="button" className="gc-wb-pill active icon-chip" onClick={() => setShowNew((v) => !v)}>
            <IcoPlus size={12} />
            <span>{showNew ? 'Cancel' : 'New Poll'}</span>
          </button>
          <button type="button" className="gc-wb-icon" onClick={onClose} title="Close polls">
            <IcoX size={15} />
          </button>
        </div>
      </div>

      <div className="gc-polls-body">
        {showNew && (
          <form className="gc-poll-form" onSubmit={handleCreate}>
            <input
              className="modal-input"
              placeholder="Ask a quick question…"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={140}
              required
            />
            {options.map((opt, idx) => (
              <input
                key={idx}
                className="modal-input"
                placeholder={`Option ${idx + 1}`}
                value={opt}
                onChange={(e) => setOptions((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))}
                maxLength={80}
                required={idx < 2}
              />
            ))}
            <div className="gc-poll-form-row">
              {options.length < 5 && (
                <button type="button" className="gc-wb-pill" onClick={() => setOptions((prev) => [...prev, ''])}>
                  + Add option
                </button>
              )}
              <button type="submit" className="btn-sm green">Launch Poll</button>
            </div>
          </form>
        )}

        {polls.length === 0 && !showNew && (
          <p className="gc-poll-empty">No polls yet. Launch one for instant audience feedback.</p>
        )}

        {polls.map((poll) => {
          const voteVals = Object.values(poll.votes || {});
          const total = voteVals.length;
          const myVote = poll.votes?.[myUsername];
          return (
            <div key={poll.id} className="gc-poll-card">
              <div className="gc-poll-q">
                <span>{poll.question}</span>
                {poll.closed && <span className="gc-poll-closed">Closed</span>}
              </div>
              <div className="gc-poll-opts">
                {poll.options.map((opt) => {
                  const count = voteVals.filter((v) => v === opt.id).length;
                  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                  const selected = myVote === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={poll.closed}
                      className={`gc-poll-opt ${selected ? 'selected' : ''}`}
                      onClick={() => handleVote(poll.id, opt.id)}
                    >
                      <span className="gc-poll-bar" style={{ width: `${pct}%` }} />
                      <span className="gc-poll-opt-lbl">
                        {selected && <IcoCheck size={12} />} {opt.text}
                      </span>
                      <span className="gc-poll-opt-pct">{pct}% ({count})</span>
                    </button>
                  );
                })}
              </div>
              <div className="gc-poll-foot">
                <span>{total} vote{total === 1 ? '' : 's'} · by @{poll.createdBy}</span>
                {!poll.closed && poll.createdBy === myUsername && (
                  <button type="button" className="gc-wb-pill" onClick={() => handleClosePoll(poll.id)}>
                    End poll
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
