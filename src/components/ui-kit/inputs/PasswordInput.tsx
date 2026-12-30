import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export interface PasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  inputClassName?: string;
  buttonClassName?: string;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  className = '',
  inputClassName = '',
  buttonClassName = '',
  disabled,
  ...rest
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className={`relative w-full min-w-0 ${className}`}>
      <input
        {...rest}
        disabled={disabled}
        type={visible ? 'text' : 'password'}
        className={`${inputClassName} pr-11`}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
        title={visible ? 'Скрыть пароль' : 'Показать пароль'}
        className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-pink-600 hover:text-orange-600 hover:bg-pink-100/70 transition-colors cursor-pointer disabled:opacity-40 ${buttonClassName}`}
      >
        {visible ? <EyeOff className="w-4 h-4 shrink-0" /> : <Eye className="w-4 h-4 shrink-0" />}
      </button>
    </div>
  );
};

export default PasswordInput;
