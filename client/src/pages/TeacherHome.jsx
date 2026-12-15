import React, { useCallback, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { upload } from '../api';
import { applyImportedLayout, dataUriToFile, parsePortableQuiz } from '../portableQuiz.js';
import { toPayload } from '../questionModel.js';
import WorkspaceHero from '../components/WorkspaceHero.jsx';
import FormatMenu from '../components/FormatMenu.jsx';
import { usePrompt } from '../components/PromptProvider.jsx';
import ExportProgressDialog from '../components/ExportProgressDialog.jsx';
import { useExportJob } from '../useExportJob.js';
import { groupQuizzesBySubject } from '../groupQuizzesBySubject.js';

function QuizSharePanel({ quiz, onClose }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const { data: shares, isLoading, isError, error } = useQuery({
    queryKey: ['quiz-shares', quiz.id],
    queryFn: () => api(`/api/teacher/quizzes/${quiz.id}/shares`),
  });
  const addShare = useMutation({
    mutationFn: () => api(`/api/teacher/quizzes/${quiz.id}/shares`, { method: 'POST', body: { email } }),
    onSuccess: () => {
      setEmail('');
      qc.invalidateQueries({ queryKey: ['quiz-shares', quiz.id] });
    },
  });
  const removeShare = useMutation({
    mutationFn: (teacherId) => api(`/api/teacher/quizzes/${quiz.id}/shares/${teacherId}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quiz-shares', quiz.id] }),
  });

  return (
    <div className="card quiz-share-panel">
      <div className="row between">
        <h4>Professors amb accés a «{quiz.title}»</h4>
        <button className="secondary" onClick={onClose}>Tanca</button>
      </div>
      <form className="row" onSubmit={(event) => { event.preventDefault(); addShare.mutate(); }}>
        <label className="visually-hidden" htmlFor={`share-email-${quiz.id}`}>Correu del professor</label>
        <input id={`share-email-${quiz.id}`} className="teacher-action-input" type="email" required maxLength={254} placeholder="correu@inspalamos.cat" value={email} onChange={(event) => setEmail(event.target.value)} />
        <button disabled={!email.trim() || addShare.isPending}>{addShare.isPending ? 'Compartint…' : 'Comparteix'}</button>
      </form>
      {addShare.error && <p className="error">{addShare.error.message}</p>}
      {isLoading && <p className="muted">Carregant accessos…</p>}
      {isError && <p className="error">No s’han pogut carregar els accessos: {error.message}</p>}
      {!isLoading && !isError && !shares?.length && <p className="muted">Encara no s’ha compartit amb cap professor.</p>}
      {shares?.map((share) => (
        <div className="row between quiz-share-entry" key={share.teacherId}>
          <span>{share.teacher.name || share.teacher.email} <span className="muted">{share.teacher.name ? `· ${share.teacher.email}` : ''}</span></span>
          <button className="danger" disabled={removeShare.isPending} onClick={() => removeShare.mutate(share.teacherId)}>Retira l’accés</button>
        </div>
      ))}
      {removeShare.error && <p className="error">{removeShare.error.message}</p>}
    </div>
  );
}

export default function TeacherHome() {
  const { confirm } = usePrompt();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [title, setTitle] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [gradeAction, setGradeAction] = useState(null);
  const [gradeMessage, setGradeMessage] = useState({});
  const importInput = useRef(null);
  const { data: user } = useQuery({ queryKey: ['me'], queryFn: () => api('/api/me') });
  const { data, isLoading, isError, error } = useQuery({ queryKey: ['quizzes'], queryFn: () => api('/api/teacher/quizzes') });
  const isAdmin = user?.role === 'TEACHER_ADMIN';
  const [libraryTab, setLibraryTab] = useState(null);
  const libraryTabs = isAdmin
    ? [{ id: 'own', label: 'Les meves entregues' }, { id: 'all', label: 'Totes les entregues' }]
    : [{ id: 'own', label: 'Les meves entregues' }, { id: 'shared', label: 'Compartides amb mi' }];
  const activeLibraryTab = libraryTabs.some((tab) => tab.id === libraryTab)
    ? libraryTab
    : isAdmin ? 'all' : 'own';
  const [shareQuizId, setShareQuizId] = useState(null);
  const [adminSearch, setAdminSearch] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const ownQuizzes = (data || []).filter((quiz) => quiz.isOwner);
  const sharedQuizzes = (data || []).filter((quiz) => !quiz.isOwner && quiz.isSharedWithMe);
  const owners = [...new Map((data || []).map((quiz) => [quiz.teacherId, quiz.teacher])).values()]
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'ca'));
  const adminQuizzes = (data || []).filter((quiz) => {
    const ownerMatches = !ownerFilter || String(quiz.teacherId) === ownerFilter;
    const term = adminSearch.trim().toLocaleLowerCase('ca');
    const textMatches = !term || `${quiz.title} ${quiz.subject} ${quiz.teacher.name || ''} ${quiz.teacher.email}`.toLocaleLowerCase('ca').includes(term);
    return ownerMatches && textMatches;
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['quizzes'] });
  const onExportFinished = useCallback((job) => {
    const results = job.results || [];
    const updated = results.filter((row) => row.ok && !row.skipped).length;
    const skipped = results.filter((row) => row.skipped).length;
    const failed = results.filter((row) => !row.ok).length;
    let text;
    if (job.state === 'error') text = job.error || 'No s’han pogut exportar les notes.';
    else if (job.state === 'cancelled') text = `Exportació cancel·lada: ${updated} notes actualitzades${failed ? `; ${failed} errors` : ''}.`;
    else text = `${updated} notes actualitzades a Classroom${skipped ? `; ${skipped} ja estaven al dia` : ''}${failed ? `; ${failed} errors` : ''}.`;
    setGradeMessage((messages) => ({ ...messages, [job.quizId]: { text, error: job.state === 'error' || failed > 0 } }));
    qc.invalidateQueries({ queryKey: ['quizzes'] });
  }, [qc]);
  const exportJob = useExportJob({ onFinished: onExportFinished });
  const create = useMutation({
    mutationFn: () => api('/api/teacher/quizzes', { method: 'POST', body: { title } }),
    onSuccess: (q) => nav(`/t/quiz/${q.id}`),
  });
  const dup = useMutation({ mutationFn: (id) => api(`/api/teacher/quizzes/${id}/duplicate`, { method: 'POST' }), onSuccess: refresh });
  const del = useMutation({ mutationFn: (id) => api(`/api/teacher/quizzes/${id}`, { method: 'DELETE' }), onSuccess: refresh });

  const runGradeAction = async (quiz, action) => {
    setGradeMessage((messages) => ({ ...messages, [quiz.id]: '' }));
    if (action === 'classroom') {
      // L'exportació va en segon pla amb progrés: el resultat arriba a onExportFinished.
      await exportJob.start(quiz.id, { returnToStudents: false });
      return;
    }
    setGradeAction({ id: quiz.id, action });
    try {
      const result = await api(`/api/teacher/quizzes/${quiz.id}/regrade`, { method: 'POST' });
      setGradeMessage((messages) => ({ ...messages, [quiz.id]: { text: `${result.regraded} intents reavaluats; ${result.pendingReview} pendents de revisió manual.` } }));
      refresh();
    } catch (error) {
      setGradeMessage((messages) => ({ ...messages, [quiz.id]: { text: error.message, error: true } }));
    } finally {
      setGradeAction(null);
    }
  };

  const deleteQuiz = async (quiz) => {
    const accepted = await confirm('S’esborraran l’entrega i tots els intents. Aquesta acció no es pot desfer.', {
      title: `Esborrar «${quiz.title}»?`,
      confirmLabel: 'Esborra',
      danger: true,
    });
    if (accepted) del.mutate(quiz.id);
  };

  const importQuiz = async (file) => {
    setImportBusy(true);
    setImportMessage('');
    let created;
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error('El fitxer no pot superar els 50 MiB.');
      const portable = parsePortableQuiz(JSON.parse(await file.text()));
      created = await api('/api/teacher/quizzes', {
        method: 'POST',
        body: {
          title: portable.title,
          description: portable.description,
          maxScore: portable.maxScore,
          shuffleQuestions: portable.shuffleQuestions,
          allowRetry: portable.allowRetry,
          maxAttempts: portable.allowRetry ? portable.maxAttempts : 1,
          negativePenalty: portable.negativePenalty,
          gradeToExport: portable.gradeToExport,
          showResults: portable.showResults,
          showResultsFrom: portable.showResultsFrom,
          showReferenceAnswer: portable.showReferenceAnswer,
          published: false,
        },
      });
      const createdQuestions = [];
      for (const draft of portable.drafts) {
        const imageUrl = draft.image ? (await upload('/api/files/question-image', dataUriToFile(draft.image))).imageUrl : null;
        createdQuestions.push(await api(`/api/teacher/quizzes/${created.id}/questions`, {
          method: 'POST',
          body: toPayload({ ...draft, imageUrl }),
        }));
      }
      await applyImportedLayout(api, created.id, portable.drafts, createdQuestions);
      nav(`/t/quiz/${created.id}`);
    } catch (error) {
      if (created) {
        try { await api(`/api/teacher/quizzes/${created.id}`, { method: 'DELETE' }); } catch { /* Keep the original import error. */ }
      }
      setImportMessage(error.message || 'No s’ha pogut importar el fitxer.');
      setImportBusy(false);
    }
  };

  const renderQuizGroups = (quizzes, { showOwner = false } = {}) => groupQuizzesBySubject(quizzes).map(([subject, group]) => (
    <section className="subject-section" key={subject}>
      <h3>{subject}</h3>
      {group.map((q) => {
        const canManageShares = isAdmin || q.isOwner;
        const canExport = q.classrooms?.some((link) => link.linkedByTeacherId === user?.id);
        return (
          <React.Fragment key={q.id}>
            <div className="card row between quiz-row">
              <div>
                <Link to={`/t/quiz/${q.id}`}><b>{q.title}</b></Link>{' '}
                <span className="badge">{q.published ? 'Publicada' : 'Esborrany'}</span>
                {showOwner && <div className="muted quiz-owner">Propietari: {q.teacher.name || q.teacher.email}{q.isSharedWithMe ? ' · compartida amb tu' : ''}</div>}
                <div className="muted">{q._count.questions} preguntes · {q._count.attempts} intents{q.classrooms?.length > 0 && ` · Classroom (${q.classrooms.length})`}</div>
                {showOwner && q.classrooms?.length > 0 && (
                  <div className="muted quiz-owner">Classroom vinculat per: {[...new Map(q.classrooms.map((link) => [link.linkedByTeacherId, link.linkedByTeacher])).values()].map((teacher) => teacher.name || teacher.email).join(', ')}</div>
                )}
                {q.gradingStatus?.needsRegrade > 0 && <p className="grade-warning">Hi ha {q.gradingStatus.needsRegrade} intents corregits amb una versió anterior de les preguntes.</p>}
                {q.gradingStatus?.pendingReview > 0 && <p className="grade-warning">Hi ha {q.gradingStatus.pendingReview} intents pendents de revisió manual.</p>}
                {q.gradingStatus?.classroomUpdates > 0 && <p className="grade-warning">Les notes exportades a Classroom han canviat per a {q.gradingStatus.classroomUpdates} alumnes.</p>}
                {gradeMessage[q.id] && <p className={gradeMessage[q.id].error ? 'error' : 'muted'}>{gradeMessage[q.id].text}</p>}
              </div>
              <div className="row">
                <Link to={`/t/quiz/${q.id}/attempts`}>Intents</Link>
                {q.gradingStatus?.needsRegrade > 0 && <button disabled={gradeAction?.id === q.id || (exportJob.running && exportJob.quizId === q.id)} onClick={() => runGradeAction(q, 'regrade')}>{gradeAction?.id === q.id && gradeAction.action === 'regrade' ? 'Reavaluant…' : 'Reavalua intents'}</button>}
                {canExport && q.classrooms?.length > 0 && <button className="secondary" disabled={(exportJob.running && exportJob.quizId === q.id) || gradeAction?.id === q.id || q.gradingStatus?.needsRegrade > 0 || q.gradingStatus?.pendingReview > 0} onClick={() => runGradeAction(q, 'classroom')}>{exportJob.running && exportJob.quizId === q.id ? `Exportant… ${exportJob.progress.done}/${exportJob.progress.total || '?'}` : q.gradingStatus?.classroomUpdates > 0 ? 'Actualitza Classroom' : 'Exporta notes'}</button>}
                {canManageShares && <button className="secondary" onClick={() => setShareQuizId(shareQuizId === q.id ? null : q.id)}>{shareQuizId === q.id ? 'Tanca accessos' : 'Comparteix'}</button>}
                <button className="secondary" onClick={() => dup.mutate(q.id)}>Duplica</button>
                {(q.isOwner || isAdmin) && <button className="danger" disabled={exportJob.running && exportJob.quizId === q.id} onClick={() => deleteQuiz(q)}>Esborra</button>}
              </div>
            </div>
            {shareQuizId === q.id && canManageShares && <QuizSharePanel quiz={q} onClose={() => setShareQuizId(null)} />}
          </React.Fragment>
        );
      })}
    </section>
  ));

  return (
    <div>
      <WorkspaceHero eyebrow="ESPAI PROFESSORAT" title={isAdmin ? 'Activitats del centre' : 'Les teves entregues'} description="Dissenya, publica i revisa activitats." />
      <div className="card row create-panel">
        <div className="create-panel-label"><span className="eyebrow">NOVA ACTIVITAT</span><span>Comença una entrega</span></div>
        <input className="teacher-action-input" type="text" style={{ flex: 1, width: 'auto' }} placeholder="Títol de la nova entrega" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button disabled={!title.trim() || create.isPending} onClick={() => create.mutate()}>Crea entrega <span aria-hidden="true">↗</span></button>
      </div>
      <div className="row import-tools">
        <button className="secondary" disabled={importBusy} onClick={() => importInput.current?.click()}>{importBusy ? 'Important…' : 'Importa JSON'}</button>
        <input ref={importInput} className="visually-hidden" type="file" accept=".json,application/json" tabIndex={-1} aria-label="Fitxer JSON d’una entrega" onChange={(event) => event.target.files[0] && importQuiz(event.target.files[0])} />
        <FormatMenu />
        {importMessage && <span className="error">{importMessage}</span>}
      </div>
      <div className="panel-heading list-heading"><div><span className="eyebrow">BIBLIOTECA</span><h2>Biblioteca</h2></div><span className="panel-index">02 / GESTIÓ</span></div>
      <div className="library-tabs" role="group" aria-label="Seccions de la biblioteca">
        {libraryTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className="library-tab"
            aria-pressed={activeLibraryTab === tab.id}
            onClick={() => setLibraryTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {isLoading && <p>Carregant…</p>}
      {isError && <p className="error">No s’han pogut carregar les entregues: {error.message}</p>}
      {isAdmin && activeLibraryTab === 'all' && data?.length > 0 && (
        <div className="row admin-library-filters">
          <label>Cerca<input className="teacher-action-input admin-library-search-input" type="search" value={adminSearch} onChange={(event) => setAdminSearch(event.target.value)} placeholder="Títol, assignatura o professor" /></label>
          <label>Propietari
            <select value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value)}>
              <option value="">Tots</option>
              {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name || owner.email}</option>)}
            </select>
          </label>
        </div>
      )}
      {!isLoading && !isError && isAdmin && activeLibraryTab === 'own' && (
        ownQuizzes.length ? renderQuizGroups(ownQuizzes) : <div className="card empty-state">Encara no has creat cap activitat.</div>
      )}
      {!isLoading && !isError && isAdmin && activeLibraryTab === 'all' && !data?.length && <div className="card empty-state">Encara no hi ha cap activitat.</div>}
      {!isLoading && !isError && isAdmin && activeLibraryTab === 'all' && !!data?.length && (
        adminQuizzes.length ? renderQuizGroups(adminQuizzes, { showOwner: true }) : <div className="card empty-state">No hi ha activitats que coincideixin amb els filtres.</div>
      )}
      {!isLoading && !isError && !isAdmin && activeLibraryTab === 'own' && (
        ownQuizzes.length ? renderQuizGroups(ownQuizzes) : <div className="card empty-state">Encara no has creat cap activitat.</div>
      )}
      {!isLoading && !isError && !isAdmin && activeLibraryTab === 'shared' && (
        sharedQuizzes.length ? renderQuizGroups(sharedQuizzes, { showOwner: true }) : <div className="card empty-state">No tens activitats compartides.</div>
      )}
      <ExportProgressDialog
        open={exportJob.open}
        state={exportJob.state}
        job={exportJob.job}
        progress={exportJob.progress}
        error={exportJob.error}
        quizTitle={data?.find((quiz) => quiz.id === exportJob.quizId)?.title}
        onCancel={exportJob.cancel}
        onClose={exportJob.close}
        onRetry={exportJob.retry}
      />
    </div>
  );
}
