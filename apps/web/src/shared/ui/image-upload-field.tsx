'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { Button } from './button';
import { Input } from './input';

type Props = {
  label: string;
  value: string;
  placeholder: string;
  onChange: (url: string) => void;
  localOnly?: boolean;
  selectedFile?: File | null;
  onFileChange?: (file: File | null) => void;
};

/** Универсальное поле для загрузки изображения с сохранением возможности указать внешний URL. */
export function ImageUploadField({
  label,
  value,
  placeholder,
  onChange,
  onFileChange,
  localOnly = false,
  selectedFile,
}: Props) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [internalFile, setInternalFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const file = selectedFile === undefined ? internalFile : selectedFile;
  useEffect(() => {
    if (file && previewUrl) return () => URL.revokeObjectURL(previewUrl);
  }, [file, previewUrl]);
  const preview = file
    ? previewUrl
    : localOnly && !/^\/uploads\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(value)
      ? null
      : value;
  function selectFile(file: File | null) {
    if (input.current) input.current.value = '';
    const invalid =
      file &&
      (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) ||
        !file.size ||
        file.size > 10 * 1024 * 1024);
    const next = invalid ? null : file;
    setPreviewUrl(next ? URL.createObjectURL(next) : null);
    setError(invalid ? 'Выберите непустое изображение JPEG, PNG или WebP до 10\u00a0МБ.' : '');
    if (selectedFile === undefined) setInternalFile(next);
    onFileChange?.(next);
  }

  return (
    <div className="grid min-w-0 content-start gap-2">
      <label htmlFor={inputId} className="text-sm font-bold text-teal-700">
        {label}
      </label>
      <div className="flex flex-wrap gap-3">
        <Input
          id={inputId}
          name={inputId}
          autoComplete="off"
          spellCheck={false}
          pattern={
            localOnly && !file ? '/uploads/[a-zA-Z0-9_\\-]+[.](jpg|jpeg|png|webp)' : undefined
          }
          className="min-w-0 flex-1 basis-40"
          type="text"
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            selectFile(null);
            onChange(event.target.value);
          }}
        />
        <input
          ref={input}
          aria-label={label}
          hidden
          tabIndex={-1}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            const selected = event.target.files?.[0];
            if (selected) selectFile(selected);
          }}
        />
        <Button
          type="button"
          variant="outline"
          aria-label={'Выбрать файл — ' + label}
          onClick={() => input.current?.click()}
        >
          Выбрать файл
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger-600">
          {error}
        </p>
      )}
      {file && (
        <div className="flex items-center gap-2">
          <span className="min-w-0 truncate text-sm">{file.name}</span>
          <Button type="button" variant="outline" onClick={() => selectFile(null)}>
            Отменить выбор
          </Button>
        </div>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        JPEG, PNG или WebP до 10&nbsp;МБ.{' '}
        {localOnly ? 'Укажите путь /uploads/ или выберите файл.' : 'Можно указать URL.'}
      </p>
      {preview ? (
        <picture>
          <img
            width={320}
            height={224}
            className="max-h-56 max-w-full rounded-xl border border-cream-200 object-contain"
            src={preview}
            alt={'Предпросмотр — ' + label}
          />
        </picture>
      ) : null}
    </div>
  );
}
