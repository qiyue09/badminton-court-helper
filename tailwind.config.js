/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // 品牌色
        brand: {
          primary: '#07C160',
          'primary-dark': '#06AD56',
          'primary-light': '#E8F8EE',
          'primary-bg': '#F0FAF4',
          'primary-hover': '#06C05A',
          'primary-pressed': '#059A4C',
        },
        // 文字色
        text: {
          primary: '#1A1A2E',
          secondary: '#666680',
          tertiary: '#9999A8',
          disabled: '#C0C0CC',
          inverse: '#FFFFFF',
          link: '#07C160',
        },
        // 表面色
        surface: {
          primary: '#FFFFFF',
          secondary: '#FAFAFA',
          tertiary: '#F5F5F5',
          hover: '#FAFAFA',
          pressed: '#F5F5F5',
          card: '#FFFFFF',
          border: '#F0F0F3',
          'border-light': '#F5F5F8',
        },
        // 边框色
        border: {
          DEFAULT: '#F0F0F3',
          light: '#F5F5F8',
          medium: '#E8E8ED',
          focus: '#07C160',
        },
        // 状态色
        status: {
          success: '#07C160',
          'success-bg': '#E8F8EE',
          warning: '#FF6B35',
          'warning-bg': '#FFF3ED',
          danger: '#E53935',
          'danger-bg': '#FDECEA',
          info: '#3B82F6',
          'info-bg': '#EFF6FF',
        },
        // 背景
        bg: {
          page: '#F7F7F7',
          overlay: 'rgba(0, 0, 0, 0.5)',
        },
        // 兼容旧引用
        wechat: {
          green: '#07C160',
          bg: '#F7F7F7',
        },
      },
      borderRadius: {
        'xs': '4px',
        'sm': '8px',
        'md': '12px',
        'lg': '16px',
        'xl': '20px',
        '2xl': '24px',
      },
      boxShadow: {
        'card': '0 2px 8px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.06)',
        'card-hover': '0 4px 16px rgba(0,0,0,0.08), 0 2px 4px rgba(0,0,0,0.04)',
        'card-pressed': '0 1px 4px rgba(0,0,0,0.04)',
        'button': '0 2px 8px rgba(7,193,96,0.24)',
        'drawer': '0 -4px 24px rgba(0,0,0,0.08)',
        'modal': '0 8px 32px rgba(0,0,0,0.12)',
        'popover': '0 4px 16px rgba(0,0,0,0.12)',
      },
      fontSize: {
        'display': ['22px', { lineHeight: '28px', fontWeight: '700' }],
        'page-title': ['18px', { lineHeight: '24px', fontWeight: '700' }],
        'section-title': ['16px', { lineHeight: '22px', fontWeight: '600' }],
        'body-lg': ['16px', { lineHeight: '22px' }],
        'body': ['14px', { lineHeight: '20px' }],
        'caption': ['12px', { lineHeight: '16px' }],
        'tiny': ['10px', { lineHeight: '14px' }],
      },
      spacing: {
        '1': '4px',
        '2': '8px',
        '3': '12px',
        '4': '16px',
        '5': '20px',
        '6': '24px',
        '8': '32px',
        '10': '40px',
        '12': '48px',
      },
      transitionDuration: {
        'fast': '150ms',
        'normal': '200ms',
        'slow': '300ms',
      },
      transitionTimingFunction: {
        'ease': 'cubic-bezier(0.4, 0, 0.2, 1)',
        'spring': 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      },
      zIndex: {
        'sticky': '10',
        'overlay': '50',
        'drawer': '60',
        'modal': '70',
        'toast': '80',
        'popover': '90',
      },
    },
  },
  plugins: [],
}
