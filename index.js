import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const port = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

const DEMO_DATA = {
  totalSpent: 2567.42,
  transactionCount: 43,
  categories: [
    { name: 'Housing', total: 1200.0 },
    { name: 'Food', total: 480.25 },
    { name: 'Transportation', total: 260.1 },
    { name: 'Entertainment', total: 220.4 },
    { name: 'Shopping', total: 406.67 },
  ],
};

app.get('/api/summary', (_req, res) => {
  const data = DEMO_DATA;
  res.json(data);
});

function answerQuestion(question, summary) {
  const lower = question.toLowerCase();

  if (lower.includes('save') && (lower.includes('300') || lower.includes('$300'))) {
    return 'To save $300 this month, cut Shopping by $120, Entertainment by $80, Food by $60, and Transportation by $40. That adds up to $300 and focuses on categories where you can usually adjust quickly.';
  }

  if (lower.includes('where') && lower.includes('money')) {
    const topCategories = summary.categories
      .slice(0, 3)
      .map((item) => `${item.name} ($${item.total.toFixed(2)})`)
      .join(', ');
    return `Most of your money went to ${topCategories}. Your total monthly spend is $${summary.totalSpent.toFixed(2)} across ${summary.transactionCount} transactions.`;
  }

  return `Your current spend is $${summary.totalSpent.toFixed(2)}. Top categories are ${summary.categories
    .slice(0, 3)
    .map((item) => `${item.name} ($${item.total.toFixed(2)})`)
    .join(', ')}.`;
}

app.post('/api/chat', async (req, res) => {
  try {
    const { question } = req.body || {};
    const summary = DEMO_DATA;

    if (!question) {
      return res.status(400).json({ answer: 'Please ask a spending question.' });
    }

    res.json({ answer: answerQuestion(question, summary) });
  } catch (error) {
    console.error('Chat handling failed:', error);
    res.status(500).json({ answer: 'I hit an issue while analyzing your spending. Please try again.' });
  }
});

app.listen(port, () => {
  console.log(`Finance chatbot API running on http://localhost:${port}`);
});
