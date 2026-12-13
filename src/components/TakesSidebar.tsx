import React from 'react';
import { Download, FileAudio, Star, Trash2 } from 'lucide-react';
import type { TakeItem } from '../types/audio';

interface TakesSidebarProps {
  takes: TakeItem[];
  activeTakeId: string | null;
  onSelectTake: (id: string) => void;
  onToggleStar: (id: string) => void;
  onDeleteTake: (id: string) => void;
  onExportWav: (take: TakeItem, bitDepth: 16 | 24, processed: boolean) => void;
}

export const TakesSidebar: React.FC<TakesSidebarProps> = ({
  takes,
  activeTakeId,
  onSelectTake,
  onToggleStar,
  onDeleteTake,
  onExportWav,
}) => {
  return (
    <div className="takes-panel">
      <div className="panel-header">
        <div className="panel-title">
          <FileAudio size={15} className="accent-cyan" />
          <span>录音片段库 ({takes.length})</span>
        </div>
      </div>

      <div className="takes-list">
        {takes.length === 0 ? (
          <div className="takes-empty">
            暂无录音片段
            <span>录制或导入音频后会保存在这里，方便多条对比选优</span>
          </div>
        ) : (
          takes.map((take) => {
            const isSelected = take.id === activeTakeId;
            const m = take.processedMetrics || take.rawMetrics;
            return (
              <div
                key={take.id}
                className={`take-item ${isSelected ? 'active' : ''}`}
                onClick={() => onSelectTake(take.id)}
              >
                <div className="take-item-top">
                  <button
                    className={`icon-btn ${take.starred ? 'starred' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStar(take.id);
                    }}
                    title="标星优选片段"
                  >
                    <Star size={13} fill={take.starred ? '#fbbf24' : 'none'} />
                  </button>
                  <span className="take-name" title={take.name}>
                    {take.name}
                  </span>
                  <button
                    className="icon-btn danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteTake(take.id);
                    }}
                    title="删除片段"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                <div className="take-meta">
                  <span>{m.duration.toFixed(2)}s</span>
                  <span>
                    {m.lufs > -80 ? `${m.lufs.toFixed(1)} LUFS` : '--'}
                  </span>
                  {take.processedBuffer && (
                    <span className="tag-au">AU 已优化</span>
                  )}
                </div>

                {isSelected && (
                  <div className="take-export-row" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="btn-export"
                      onClick={() => onExportWav(take, 16, Boolean(take.processedBuffer))}
                    >
                      <Download size={12} />
                      WAV 16-bit
                    </button>
                    <button
                      className="btn-export"
                      onClick={() => onExportWav(take, 24, Boolean(take.processedBuffer))}
                    >
                      <Download size={12} />
                      WAV 24-bit
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
