import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import Logo from '../components/Logo';
import EmptyState from '../components/EmptyState';

// Any address the app has no page for. Signed-in people keep the usual header; visitors get the logo.
const NotFound = () => {
  const { user, loading } = useAuth();
  if (loading) return null;

  const message = (
    <EmptyState
      title="Nothing here"
      message="This address does not lead anywhere. It may have a typo, or the page was moved."
      action={
        <Link to={user ? '/dashboard' : '/'} className="link">
          {user ? 'Go to the feed' : 'Go to the start page'}
        </Link>
      }
    />
  );

  return user ? (
    <Layout>
      <div className="wrap not-found">{message}</div>
    </Layout>
  ) : (
    <div className="app paper">
      <header className="topbar">
        <div className="wrap">
          <Logo />
        </div>
      </header>
      <div className="wrap not-found">{message}</div>
    </div>
  );
};

export default NotFound;
