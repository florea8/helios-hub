import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { errorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import PasswordInput from './PasswordInput';

const DeleteAccount = () => {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const remove = async (e) => {
    e.preventDefault();
    setDeleting(true);
    setError('');
    try {
      await api.delete('/api/auth/account', { data: { password } });
      logout();
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not delete your account.'));
      setDeleting(false);
    }
  };

  return (
    <form className="form" onSubmit={remove}>
      <p>
        This deletes your profile, posts, replies, messages and the rooms you started, for everyone. It cannot be
        undone.
      </p>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      <label className="field">
        <span className="label">Your password</span>
        <PasswordInput
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoFocus
        />
      </label>
      <button type="submit" className="button button-primary" disabled={deleting}>
        Delete my account
      </button>
    </form>
  );
};

export default DeleteAccount;
