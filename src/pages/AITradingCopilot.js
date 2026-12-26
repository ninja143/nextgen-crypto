// AI Trading Copilot & Sentiment Analyzer (#9)
// Natural language trading query + AI trading signals & sentiment heatmap

import { useEffect, useState, useCallback } from 'react';
import { Icon } from '@iconify/react';
import {
  Box,
  Container,
  Typography,
  Card,
  CardContent,
  CardHeader,
  TextField,
  Button,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Alert,
  Chip,
  Paper
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const PAIRS = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT'];

const SIGNAL_COLOR = {
  buy: 'success.main',
  sell: 'error.main',
  hold: 'warning.main'
};

const sentimentLabel = (score) => {
  if (score >= 0.6) return 'bullish';
  if (score <= 0.4) return 'bearish';
  return 'neutral';
};

export default function AITradingCopilot() {
  const [pair, setPair] = useState('BTC/USDT');
  const [signal, setSignal] = useState(null);
  const [queryText, setQueryText] = useState('');
  const [answer, setAnswer] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchSignal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get('/api/v1/ai/signal', { params: { pair } });
      setSignal(res.data.data);
    } catch (err) {
      setError(err.message || 'Failed to load AI signal');
    } finally {
      setLoading(false);
    }
  }, [pair]);

  const handleQuery = async (e) => {
    e.preventDefault();
    if (!queryText.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await axios.post('/api/v1/ai/query', { query_text: queryText, pair });
      setAnswer(res.data.data.answer);
      setSignal(res.data.data);
    } catch (err) {
      setError(err.message || 'Failed to process query');
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/ai/history');
      setHistory(res.data.data.history);
    } catch (err) {
      console.error('history load error:', err.message);
    }
  }, []);

  useEffect(() => {
    fetchSignal();
    loadHistory();
  }, [pair, fetchSignal, loadHistory]);

  const sentimentChipColor = (score) => {
    const label = sentimentLabel(score);
    if (label === 'bullish') return 'success';
    if (label === 'bearish') return 'error';
    return 'warning';
  };

  return (
    <Page title="AI Trading Copilot | CryptoEver">
      <Container maxWidth="lg">
        <Typography variant="h3" component="h1" gutterBottom sx={{ mb: 3 }}>
          AI Trading Copilot
        </Typography>
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 2 }}>
              Get AI-powered trading signals, social sentiment heatmaps, and risk warnings for your pairs.
            </Typography>
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 3 }}>
              <TextField
                select
                value={pair}
                onChange={(e) => setPair(e.target.value)}
                label="Pair"
                selectVariant="outlined"
                size="small"
              >
                {PAIRS.map((p) => (
                  <MenuItem key={p} value={p}>
                    {p}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant="contained"
                onClick={fetchSignal}
                disabled={loading}
                size="small"
                startIcon={<Icon icon="material-symbols:refresh" />}
              >
                Refresh Signal
              </Button>
            </Box>
            {error && <Alert severity="error">{error}</Alert>}
            {signal && (
              <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', mt: 2 }}>
                <Chip
                  label={signal.signal.toUpperCase()}
                  color={SIGNAL_COLOR[signal.signal]}
                  sx={{ fontWeight: 700 }}
                />
                <Chip label={`Confidence ${signal.confidence}%`} color="primary" />
                <Chip label={signal.sentiment.sources.join(', ')} color="default" size="small" />
                <Typography variant="body2" color="text.secondary" sx={{ ml: 1 }}>
                  Generated {new Date(signal.generated_at).toLocaleTimeString()}
                </Typography>
              </Box>
            )}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader title="Ask the AI Copilot" subheader="Natural language trading query" />
          <CardContent sx={{ pt: 0 }}>
            <form onSubmit={handleQuery} style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
              <TextField
                fullWidth
                xs={12}
                sm="auto"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="e.g. Should I buy BTC/USDT now? What is the risk?"
                size="small"
              />
              <Button
                type="submit"
                variant="contained"
                disabled={loading}
                size="small"
                startIcon={<Icon icon="material-symbols:smart_tooltip" />}
              >
                Ask
              </Button>
            </form>
            {answer && (
              <Paper sx={{ mt: 2, p: 2, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
                <Typography variant="body2">{answer}</Typography>
              </Paper>
            )}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader title="Sentiment Heatmap" subheader="Social sentiment across pairs" />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Pair</TableCell>
                    <TableCell align="center">Sentiment Score</TableCell>
                    <TableCell align="center">Signal</TableCell>
                    <TableCell align="center">Volume</TableCell>
                    <TableCell align="center">Sources</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {PAIRS.map((p) => {
                    const sig = signal && signal.pair === p ? signal : null;
                    const metadata = sig?.metadata;
                    let trend = null;
                    if (metadata) {
                      const parsed = typeof metadata === 'string' ? JSON.parse(metadata) : JSON.stringify(metadata);
                      trend = parsed.trend;
                    }
                    const sentiment = trend || { score: 0, volume: 0, sources: [] };
                    return (
                      <TableRow key={p} hover>
                        <TableCell component="th" scope="row">
                          {p}
                        </TableCell>
                        <TableCell align="center">
                          <Chip
                            label={`${(sentiment.score * 100).toFixed(0)}%`}
                            color={sentimentChipColor(sentiment.score)}
                            size="small"
                          />
                        </TableCell>
                        <TableCell align="center">
                          {sig ? (
                            <Chip label={sig.signal.toUpperCase()} color={SIGNAL_COLOR[sig.signal]} size="small" />
                          ) : (
                            <Chip label="—" color="default" size="small" />
                          )}
                        </TableCell>
                        <TableCell align="center">
                          {sentiment.volume ? sentiment.volume.toLocaleString() : '—'}
                        </TableCell>
                        <TableCell align="center">{sentiment.sources ? sentiment.sources.join(', ') : '—'}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Signal History" subheader="Your recent AI signal history" />
          <CardContent>
            {history.length === 0 ? (
              <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
                No signal history yet.
              </Typography>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Pair</TableCell>
                      <TableCell align="center">Signal</TableCell>
                      <TableCell align="center">Confidence</TableCell>
                      <TableCell align="center">Sentiment</TableCell>
                      <TableCell align="center">Created</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {history.map((row) => (
                      <TableRow key={row.id} hover>
                        <TableCell component="th" scope="row">
                          {row.pair}
                        </TableCell>
                        <TableCell align="center">
                          <Chip label={row.signal.toUpperCase()} color={SIGNAL_COLOR[row.signal]} size="small" />
                        </TableCell>
                        <TableCell align="center">{row.confidence}%</TableCell>
                        <TableCell align="center">{row.sentiment_score ? `${row.sentiment_score}%` : '—'}</TableCell>
                        <TableCell align="center">{new Date(row.created_at).toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>
      </Container>
    </Page>
  );
}

AITradingCopilot.propTypes = {};
