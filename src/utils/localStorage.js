export const setJwtTokenToLocalStorage = (authInfo) => {
  window.localStorage.setItem('jwtToken', JSON.stringify(authInfo));
};

export const getJwtTokenFromLocalStorage = () => {
  try {
    const raw = window.localStorage.getItem('jwtToken');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const removeJwtTokenFromLocalStorage = () => {
  window.localStorage.removeItem('jwtToken');
};
