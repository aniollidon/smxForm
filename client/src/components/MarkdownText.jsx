import React from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

export default function MarkdownText({ children, inline = false, className = '' }) {
  const content = String(children ?? '');
  const markdown = (
    <ReactMarkdown
      remarkPlugins={[remarkBreaks, remarkGfm]}
      rehypePlugins={inline ? undefined : [rehypeHighlight]}
      components={inline
        ? { p: ({ children: paragraph }) => <span className="markdown-text-inline">{paragraph}</span> }
        : { table: ({ children }) => <div className="markdown-table-scroll"><table>{children}</table></div> }}
    >
      {content}
    </ReactMarkdown>
  );

  return inline ? markdown : <div className={`markdown-text${className ? ` ${className}` : ''}`}>{markdown}</div>;
}