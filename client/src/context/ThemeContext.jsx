import React, { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('sgh_theme');
    if (saved) return saved === 'dark';
    return false; // Default to crisp Winter Frost Light mode matching festive design
  });

  const [winterMode, setWinterMode] = useState(() => {
    const saved = localStorage.getItem('sgh_winter_mode');
    return saved === null ? true : saved === 'true';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('sgh_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('sgh_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem('sgh_winter_mode', String(winterMode));
  }, [winterMode]);

  const toggleDarkMode = () => setDarkMode((prev) => !prev);
  const toggleWinterMode = () => setWinterMode((prev) => !prev);

  return (
    <ThemeContext.Provider
      value={{ darkMode, toggleDarkMode, winterMode, toggleWinterMode }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
