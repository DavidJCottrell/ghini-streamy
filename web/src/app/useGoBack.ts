import { useNavigate } from 'react-router';

/** Goes back, or to `fallback` when this screen was opened directly and there is nothing to go back to. */
export function useGoBack(fallback: string): () => void {
  const navigate = useNavigate();
  return () => {
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };
}
