import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Upload } from 'lucide-react';
import { compressImageFile } from '../../utils/imageCompress';
import { useVttStore } from '../../stores/useVttStore';

interface Props {
  label: string;
  imageUrl?: string;
  compact?: boolean;
  onBindImage: (dataUrl: string) => void;
}

export const AssetDropSlot: React.FC<Props> = ({
  label,
  imageUrl,
  compact = false,
  onBindImage,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [imageUrl]);

  const handleFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      useVttStore.getState().pushToast('请上传图片文件（PNG / JPG / WebP）', 'warn');
      return;
    }
    setLoading(true);
    try {
      const dataUrl = await compressImageFile(file, compact ? 512 : 1800, 0.84);
      onBindImage(dataUrl);
    } catch (err) {
      useVttStore
        .getState()
        .pushToast(err instanceof Error ? err.message : '图片解析或压缩失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await handleFile(file);
  };

  return (
    <div
      onClick={() => !loading && inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      title="点击或拖拽本地图片到此绑定"
      className={`group relative cursor-pointer overflow-hidden rounded-xl border-2 border-dashed transition ${
        dragging
          ? 'border-gold-400 bg-gold-500/20'
          : imageUrl
            ? 'border-obsidian-700 hover:border-gold-500/60'
            : 'border-amber-500/50 bg-amber-950/20 hover:border-gold-400 hover:bg-amber-950/35'
      } ${compact ? 'h-12 w-12 shrink-0' : 'h-28 w-full'}`}
    >
      {loading ? (
        <div className="flex h-full w-full items-center justify-center bg-obsidian-950/80 text-gold-300">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : imageUrl && !imgError ? (
        <>
          <img
            src={imageUrl}
            alt={label}
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition group-hover:opacity-100">
            <Upload className="h-4 w-4 text-gold-300" />
          </div>
        </>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center p-1 text-center text-amber-300/90">
          <ImagePlus className={compact ? 'h-4 w-4' : 'mb-1 h-5 w-5'} />
          {!compact && (
            <>
              <span className="text-xs font-semibold">{label}</span>
              <span className="text-[10px] text-slate-400">
                {imgError ? '图片加载失败 · 点击或拖入重新绑定' : '纯文本模组缺图槽位 · 拖入或点击绑定本地图片'}
              </span>
            </>
          )}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) await handleFile(f);
        }}
        className="hidden"
      />
    </div>
  );
};
