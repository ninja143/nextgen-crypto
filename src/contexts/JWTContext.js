import { createContext, useEffect, useReducer } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import PropTypes from 'prop-types';
// utils
import Axios from '../utils/axios';
import { isValidToken, setSession } from '../utils/jwt';
import {
  setJwtTokenToLocalStorage,
  getJwtTokenFromLocalStorage,
  removeJwtTokenFromLocalStorage
} from '../utils/localStorage';
import { loginUser, logOutUser } from '../redux/actions/authAction';
import { PATH_AUTH, PATH_DASHBOARD } from '../routes/paths';

// ----------------------------------------------------------------------

const initialState = {
  isAuthenticated: false,
  isInitialized: false,
  user: null
};

const handlers = {
  INITIALIZE: (state, action) => {
    const { isAuthenticated, user } = action.payload;
    return {
      ...state,
      isAuthenticated,
      isInitialized: true,
      user
    };
  },
  LOGIN: (state, action) => {
    const { user } = action.payload;

    return {
      ...state,
      isAuthenticated: true,
      user
    };
  },
  LOGOUT: (state) => ({
    ...state,
    isAuthenticated: false,
    user: null
  }),
  REGISTER: (state, action) => {
    const { user } = action.payload;

    return {
      ...state,
      isAuthenticated: true,
      user
    };
  }
};

const reducer = (state, action) => (handlers[action.type] ? handlers[action.type](state, action) : state);

const AuthContext = createContext({
  ...initialState,
  method: 'jwt',
  login: () => Promise.resolve(),
  logout: () => Promise.resolve(),
  getVerifyCode: () => Promise.resolve(),
  getVerifyCodeForPasswordReset: () => Promise.resolve(),
  register: () => Promise.resolve()
});

AuthProvider.propTypes = {
  children: PropTypes.node
};

function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [state, dispatch] = useReducer(reducer, initialState);
  const reduxDispatch = useDispatch();

  useEffect(() => {
    const initialize = () => {
      const accessToken = window.localStorage.getItem('accessToken');
      const user = getJwtTokenFromLocalStorage();

      if (accessToken && isValidToken(accessToken) && user) {
        dispatch({
          type: 'INITIALIZE',
          payload: {
            isAuthenticated: true,
            user
          }
        });
      } else {
        window.localStorage.removeItem('accessToken');
        removeJwtTokenFromLocalStorage();
        dispatch({
          type: 'INITIALIZE',
          payload: {
            isAuthenticated: false,
            user: null
          }
        });
      }
    };

    initialize();
  }, []);

  const login = async (accountName, password) => {
    const response = await Axios.post('/api/v1/users/login', {
      accountName,
      password
    });
    const { token: accessToken, data: userData } = response.data;
    const { user } = userData;

    setSession(accessToken);
    setJwtTokenToLocalStorage(user);
    reduxDispatch(loginUser(user));

    dispatch({
      type: 'LOGIN',
      payload: {
        user
      }
    });

    navigate(user.role === 'admin' ? PATH_DASHBOARD.admin.sendMessage : PATH_DASHBOARD.root);
  };

  const getVerifyCode = async (values) => {
    const response = await Axios.post('/api/v1/users/getVerifyCode', values);
    const { verifyId } = response.data?.data;
    return verifyId;
  };

  const getVerifyCodeForPasswordReset = async (email) => {
    const response = await Axios.post('/api/v1/users/getVerifyCodeForPasswordReset', {
      email
    });
    const { verifyId } = response.data?.data;
    return verifyId;
  };

  const register = async ({
    email,
    phoneNumber,
    password,
    passwordConfirm,
    accountName,
    transactionKey,
    verifyId,
    verifyCode
  }) => {
    const response = await Axios.post('/api/v1/users/signup', {
      email,
      phoneNumber,
      password,
      passwordConfirm,
      accountName,
      transactionKey,
      verifyId,
      verifyCode
    });
    const { token: accessToken, data: userData } = response.data;
    const { user } = userData;

    setSession(accessToken);
    setJwtTokenToLocalStorage(user);
    reduxDispatch(loginUser(user));

    dispatch({
      type: 'REGISTER',
      payload: {
        user
      }
    });

    navigate(PATH_DASHBOARD.root);
  };

  const logout = async () => {
    Axios.get('/api/v1/users/logout');
    setSession(null);
    removeJwtTokenFromLocalStorage();
    dispatch({ type: 'LOGOUT' });
    reduxDispatch(logOutUser());
    navigate(PATH_AUTH.login);
  };

  const resetPassword = async (verifyId, verifyCode, email, password, passwordConfirm) => {
    await Axios.post('/api/v1/users/resetPassword', {
      email,
      password,
      passwordConfirm,
      verifyId,
      verifyCode
    });
  };

  const updateProfile = (user) => {
    setJwtTokenToLocalStorage(user);
    reduxDispatch(loginUser(user));

    dispatch({
      type: 'LOGIN',
      payload: {
        user
      }
    });
  };

  return (
    <AuthContext.Provider
      value={{
        ...state,
        method: 'jwt',
        login,
        logout,
        register,
        getVerifyCode,
        getVerifyCodeForPasswordReset,
        resetPassword,
        updateProfile
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export { AuthContext, AuthProvider };
