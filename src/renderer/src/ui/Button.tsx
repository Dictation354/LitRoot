import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Icon, type IconName } from '../Icon'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Stretch to the container width. */
  block?: boolean
  /** Leading icon. */
  icon?: IconName
  ref?: Ref<HTMLButtonElement>
}

export function buttonClassName({
  variant = 'secondary',
  size = 'md',
  block = false,
  iconOnly = false,
  className = ''
}: {
  variant?: ButtonVariant | undefined
  size?: ButtonSize | undefined
  block?: boolean | undefined
  iconOnly?: boolean | undefined
  className?: string | undefined
}): string {
  return [
    'btn',
    `btn-${variant}`,
    size === 'md' ? '' : `btn-${size}`,
    block ? 'btn-block' : '',
    iconOnly ? 'btn-icon' : '',
    className
  ].filter(Boolean).join(' ')
}

/** The single button primitive: every visible button treatment in the app goes through these classes. */
export function Button({
  variant,
  size,
  block,
  icon,
  className,
  type = 'button',
  children,
  ref,
  ...props
}: ButtonProps) {
  return (
    <button ref={ref} type={type} className={buttonClassName({ variant, size, block, className })} {...props}>
      {icon && <Icon name={icon} size={size === 'sm' ? 13 : 15} />}
      {children}
    </button>
  )
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Accessible name; also used as the tooltip unless `title` is given. */
  label: string
  icon: IconName
  variant?: Exclude<ButtonVariant, 'link'>
  size?: ButtonSize
  ref?: Ref<HTMLButtonElement>
  children?: ReactNode
}

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  className,
  title,
  type = 'button',
  ref,
  children,
  ...props
}: IconButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={title ?? label}
      className={buttonClassName({ variant, size, iconOnly: true, className })}
      {...props}
    >
      <Icon name={icon} size={size === 'sm' ? 14 : size === 'lg' ? 18 : 16} />
      {children}
    </button>
  )
}
