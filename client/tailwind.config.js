/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sgh: {
          50: '#eef6ff',
          100: '#d9eaff',
          200: '#bcdaff',
          300: '#8ec2ff',
          400: '#59a0ff',
          500: '#2f7bf6',
          600: '#1d5ee8',
          700: '#1749d4',
          800: '#193cac',
          900: '#1a3688',
          950: '#152254',
        },
        emeraldBrand: {
          500: '#10b981',
          600: '#059669',
        },
      },
      boxShadow: {
        glass: '0 8px 32px rgba(15, 23, 42, 0.08)',
      },
    },
  },
  plugins: [],
};
