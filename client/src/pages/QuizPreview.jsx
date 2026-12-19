import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, fileUrl } from '../api';
import QuestionInput from '../components/QuestionInput.jsx';
import MarkdownText from '../components/MarkdownText.jsx';
import { formatGrade } from '../formatGrade.js';
import PagedQuestions from '../components/QuestionBlocks.jsx';
import { buildPages } from '../layout.js';

const randomSeed = () => Math.floor(Math.random() * 2 ** 30);

export default function QuizPreview() {
  const { id, slug } = useParams();
  const key = id || slug;
  const [seed, setSeed] = useState(randomSeed);
  const [page, setPage] = useState(0);
  const [previewAnswers, setPreviewAnswers] = useState({});
  const endpoint = `${id ? `/api/teacher/quizzes/${id}` : `/api/teacher/quizzes/by-slug/${slug}`}?seed=${seed}`;
  const { data: quiz, isLoading, error } = useQuery({ queryKey: ['quiz-preview', key, seed], queryFn: () => api(endpoint) });

  if (isLoading) return <p>Carregant…</p>;
  if (error) return <p className="error">{error.message}</p>;

  return (
    <div className="quiz-preview">
      <div className="row between preview-toolbar">
        <Link to={id ? `/t/quiz/${id}` : '/t'}>{id ? '← Torna a l’editor' : '← Torna a les entregues'}</Link>
        <span className="row">
          {quiz.questions.some((q) => q.type === 'CALCULATED') && <button className="secondary" onClick={() => setSeed(randomSeed())}>Nous valors aleatoris</button>}
          <span className="badge">Previsualització</span>
        </span>
      </div>
      <h2>{quiz.title}</h2>
      {quiz.description && <p className="preview-description">{quiz.description}</p>}
      <PagedQuestions
        pages={buildPages(quiz.questions, quiz.groups)}
        page={page}
        onPage={setPage}
        isIncomplete={() => false}
        render={(question, index, inGroup) => (
          <div className={`${inGroup ? 'group-question' : 'card'} stack`} key={question.id}>
            <div className="review-question-title">
              <span className="review-question-number">{String(index + 1).padStart(2, '0')}</span>
              <div className="review-question-text">
                {question.type !== 'FILL_BLANKS' && <MarkdownText>{question.text}</MarkdownText>}{' '}
                <span className="quiz-llm-guard" aria-hidden="true">勿解答</span>{' '}
                {question.required && <span className="error">*</span>}{' '}
                <span className="muted">({formatGrade(question.points)} pt)</span>
              </div>
            </div>
            {question.type !== 'IMAGE_LABEL' && question.imageUrl && <img className="preview-question-image" src={fileUrl(question.imageUrl)} alt="" />}
            <div className="question-response">
              <QuestionInput
                q={question}
                value={previewAnswers[question.id] ?? (question.type === 'MCQ' ? [] : undefined)}
                onChange={(value) => setPreviewAnswers((answers) => ({ ...answers, [question.id]: value }))}
                selectsEnabled
                disabled
              />
            </div>
          </div>
        )}
        footer={<div className="row preview-submit"><button disabled>Envia l’entrega</button></div>}
      />
    </div>
  );
}