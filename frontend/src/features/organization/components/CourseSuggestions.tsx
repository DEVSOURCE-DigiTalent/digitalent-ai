import { useState } from 'react';
import { Check, Plus, Sparkles } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { personInitials } from '@/lib/utils';
import { peopleLine, type CourseSuggestion } from '../lib/course-suggestions';
import { CourseDomainIcon } from './CourseArtwork';
import './course-suggestions.css';

const LEVELS = ['Chưa đạt', 'Cơ bản', 'Trung cấp', 'Nâng cao'];
const DOMAIN_SHORT = ['Dữ liệu', 'Giao tiếp', 'Sáng tạo', 'An toàn', 'Giải quyết vấn đề', 'Trí tuệ nhân tạo'];
/** Chips shown on the Khóa học strip before "+N khóa". */
const STRIP_CHIPS = 3;

/** "Nên mua · 6 người cần" beside a course not bought; the title says who. */
export function SuggestionTag({ suggestion }: { suggestion: CourseSuggestion }) {
  useUiLanguage();
  return (
    <span className="sg-tag" title={translateUi(`Cần cho ${peopleLine(suggestion.people, 8)}`)}>
      <Sparkles size={12} aria-hidden="true" />
      {translateUi(`Nên mua · ${suggestion.people.length} người cần`)}
    </span>
  );
}

/**
 * Khóa học (OW-23): the courses worth buying from the survey result, one chip each (domain · level, people); a chip
 * shows the course on the wheel, the button puts them all in the cart.
 */
export function SuggestionStrip({ suggestions, peopleCount, inCart, onPick, onAddAll }: {
  suggestions: CourseSuggestion[];
  peopleCount: number;
  inCart: (code: string) => boolean;
  onPick: (suggestion: CourseSuggestion) => void;
  onAddAll: () => void;
}) {
  useUiLanguage();
  const [expanded, setExpanded] = useState(false);
  const allInCart = suggestions.every((suggestion) => inCart(suggestion.code));
  // The courses most people need first; the rest stays one click away (the wheel badges show them all).
  const shown = expanded ? suggestions : suggestions.slice(0, STRIP_CHIPS);
  const hidden = suggestions.length - STRIP_CHIPS;
  return (
    <section className="sg-strip" aria-label={translateUi('Nên mua theo kết quả khảo sát')}>
      <span className="sg-strip__icon" aria-hidden="true"><Sparkles size={18} /></span>
      <div className="sg-strip__copy">
        <strong>{translateUi('Nên mua theo kết quả khảo sát')}</strong>
        <span>{translateUi(`${suggestions.length} khóa cho ${peopleCount} người còn dưới mức vị trí cần đạt`)}</span>
      </div>
      <ul className="sg-strip__chips">
        {shown.map((suggestion) => (
          <li key={suggestion.code}>
            <button type="button" data-course-domain={suggestion.domain} data-cart={inCart(suggestion.code) || undefined}
              title={translateUi(`Cần cho ${peopleLine(suggestion.people, 8)}`)}
              aria-label={translateUi(`${DOMAIN_SHORT[suggestion.domain - 1]} · ${LEVELS[suggestion.level]}: ${suggestion.people.length} người cần${inCart(suggestion.code) ? ', đã trong giỏ' : ''}`)}
              onClick={() => onPick(suggestion)}>
              <CourseDomainIcon domain={suggestion.domain} size={14} />
              {translateUi(`${DOMAIN_SHORT[suggestion.domain - 1]} · ${LEVELS[suggestion.level]}`)}
              <b>{suggestion.people.length}</b>
              {inCart(suggestion.code) && <Check size={13} aria-hidden="true" />}
            </button>
          </li>
        ))}
        {hidden > 0 && (
          <li>
            <button type="button" className="sg-strip__more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {translateUi(expanded ? 'Thu gọn' : `+${hidden} khóa`)}
            </button>
          </li>
        )}
      </ul>
      <button type="button" className="sg-strip__add" onClick={onAddAll} disabled={allInCart}>
        {allInCart
          ? <><Check size={14} aria-hidden="true" />{translateUi('Đã thêm vào giỏ')}</>
          : <><Plus size={14} aria-hidden="true" />{translateUi(suggestions.length > 1 ? `Thêm cả ${suggestions.length} khóa vào giỏ` : 'Thêm vào giỏ')}</>}
      </button>
    </section>
  );
}

/** The course page of a course worth buying: who needs it, with their level now and the level their position needs. */
export function SuggestionNote({ suggestion, shown = 6 }: { suggestion: CourseSuggestion; shown?: number }) {
  useUiLanguage();
  const rest = suggestion.people.length - shown;
  return (
    <section className="sg-note" aria-label={translateUi('Nên mua theo kết quả khảo sát')}>
      <span className="sg-note__icon" aria-hidden="true"><Sparkles size={18} /></span>
      <div className="sg-note__body">
        <strong>{translateUi(`Nên mua · ${suggestion.people.length} người cần khóa này`)}</strong>
        <span>{translateUi(`Theo kết quả khảo sát, họ chưa đạt mức ${LEVELS[suggestion.level]} mà vị trí yêu cầu.`)}</span>
        <ul className="sg-note__people">
          {suggestion.people.slice(0, shown).map((person) => (
            <li key={person.employeeId}>
              <span className="sg-note__avatar" aria-hidden="true">{personInitials(person.name)}</span>
              <span className="sg-note__who">
                <b>{person.name}</b>
                <small>{[person.positionName, translateUi(`${LEVELS[person.now]} → cần ${LEVELS[person.required]}`)].filter(Boolean).join(' · ')}</small>
              </span>
            </li>
          ))}
          {rest > 0 && <li className="sg-note__more">{translateUi(`+${rest} người khác`)}</li>}
        </ul>
      </div>
    </section>
  );
}
