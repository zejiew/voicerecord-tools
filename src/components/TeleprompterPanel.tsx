import React, { useEffect, useRef, useState } from 'react';
import { FileText, Pause, Play, RotateCcw, Type } from 'lucide-react';

const DEFAULT_SCRIPT = `【配音提词器 · 可直接编辑你的台词】

大家好，欢迎来到今天的配音录制现场。
在正式开始前，建议先保持安静两秒钟，
录制一小段环境底噪，方便待会儿使用 AU「捕捉噪声样本」进行精准降噪。

“当夜幕降临，城市的霓虹重新点亮，
每一个声音背后，都藏着一段值得被听见的故事。”

（提示：点击上方「自动滚动」可在录音时匀速走字，支持调节字号与滚屏速度。）`;

export const TeleprompterPanel: React.FC = () => {
  const [script, setScript] = useState(DEFAULT_SCRIPT);
  const [fontSize, setFontSize] = useState(18);
  const [speed, setSpeed] = useState(24); // px per sec
  const [isScrolling, setIsScrolling] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const scrollBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isScrolling || isEditing) return;
    let lastTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      if (scrollBoxRef.current) {
        scrollBoxRef.current.scrollTop += speed * dt;
        const maxScroll =
          scrollBoxRef.current.scrollHeight - scrollBoxRef.current.clientHeight;
        if (scrollBoxRef.current.scrollTop >= maxScroll && maxScroll > 0) {
          setIsScrolling(false);
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isScrolling, isEditing, speed]);

  const resetScroll = () => {
    setIsScrolling(false);
    if (scrollBoxRef.current) {
      scrollBoxRef.current.scrollTop = 0;
    }
  };

  return (
    <div className="teleprompter-panel">
      <div className="panel-header">
        <div className="panel-title">
          <FileText size={15} className="accent-cyan" />
          <span>配音提词器 (Teleprompter)</span>
        </div>
        <div className="prompter-controls">
          <button
            className={`btn-xs ${isEditing ? 'active' : ''}`}
            onClick={() => {
              setIsScrolling(false);
              setIsEditing((v) => !v);
            }}
          >
            {isEditing ? '完成编辑' : '编辑台词'}
          </button>
          {!isEditing && (
            <>
              <button
                className={`btn-xs ${isScrolling ? 'btn-active-cyan' : ''}`}
                onClick={() => setIsScrolling((v) => !v)}
              >
                {isScrolling ? <Pause size={12} /> : <Play size={12} />}
                {isScrolling ? '暂停' : '滚动'}
              </button>
              <button className="btn-xs" onClick={resetScroll} title="回到顶部">
                <RotateCcw size={12} />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="prompter-sliders">
        <label>
          <Type size={12} />
          <span>{fontSize}px</span>
          <input
            type="range"
            min={13}
            max={30}
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
          />
        </label>
        <label>
          <span>速度 {speed}</span>
          <input
            type="range"
            min={8}
            max={80}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          />
        </label>
      </div>

      {isEditing ? (
        <textarea
          className="prompter-textarea"
          value={script}
          onChange={(e) => setScript(e.target.value)}
          placeholder="在此粘贴或输入你的配音台词..."
        />
      ) : (
        <div
          ref={scrollBoxRef}
          className="prompter-reader"
          style={{ fontSize: `${fontSize}px` }}
        >
          <div className="prompter-guide-line" />
          <div className="prompter-text">{script}</div>
        </div>
      )}
    </div>
  );
};
