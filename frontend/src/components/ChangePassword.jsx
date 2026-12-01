import { useState } from 'react';
import api, { errorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import PasswordInput from './PasswordInput';

const ChangePassword = ({ onDone }) => {
  const { login } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/api/auth/password', { currentPassword, newPassword });
      // Every older session has just ended, this one's included, so carry on with the new token.
      await login(data.token);
      onDone();
    } catch (err) {
      setError(errorMessage(err, 'Could not change the password.'));
      setSaving(false);
    }
  };

  return (
    <form className="form" onSubmit={save}>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      <label className="field">
        <span className="label">Current password</span>
        <PasswordInput
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          required
          autoFocus
        />
      </label>
      <label className="field">
        <span className="label">New password</span>
        <PasswordInput
          autoComplete="new-password"
          placeholder="At least 6 characters"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          minLength={6}
          maxLength={100}
          required
        />
        <span className="field-hint">You will be signed out on your other devices.</span>
      </label>
      <button type="submit" className="button button-primary" disabled={saving}>
        Change password
      </button>
    </form>
  );
};

export default ChangePassword;
