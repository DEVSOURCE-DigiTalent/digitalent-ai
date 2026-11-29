using System.Text;

namespace DigiTalent.Infrastructure.AI;

/// <summary>
/// Reads a JSON object as it streams in and hands back each finished item of the arrays named at the top level, e.g.
/// <c>{"lessons":[{…},{…}],"questions":[…]}</c>: an item comes out as soon as its closing brace arrives, before the
/// rest of the answer is written. Keys may come in any order; text outside the object (a code fence) is ignored.
/// </summary>
public sealed class StreamingJsonItems
{
    private readonly HashSet<string> _arrays;
    private readonly StringBuilder _text = new();
    private int _position;
    private int _depth;
    private bool _inString;
    private bool _escaped;
    private int _stringStart = -1;
    private string? _lastString;
    private string? _topKey;
    private int _itemStart = -1;

    public StreamingJsonItems(params string[] arrays) => _arrays = new HashSet<string>(arrays, StringComparer.Ordinal);

    /// <summary>Everything received so far.</summary>
    public string Text => _text.ToString();

    /// <summary>Adds the next piece of text; returns the items it completed, with the name of their array.</summary>
    public IReadOnlyList<(string Array, string Json)> Append(string chunk)
    {
        _text.Append(chunk);
        var done = new List<(string, string)>();
        for (; _position < _text.Length; _position++)
        {
            var c = _text[_position];
            if (_inString)
            {
                if (_escaped) _escaped = false;
                else if (c == '\\') _escaped = true;
                else if (c == '"')
                {
                    _inString = false;
                    // Only the keys of the root object are needed: short, read as they are
                    if (_depth == 1) _lastString = _text.ToString(_stringStart, _position - _stringStart);
                }
                continue;
            }

            switch (c)
            {
                case '"':
                    _inString = true;
                    _stringStart = _position + 1;
                    break;
                case ':' when _depth == 1:
                    _topKey = _lastString;
                    break;
                case '{':
                case '[':
                    _depth++;
                    if (c == '{' && _depth == 3 && _topKey != null && _arrays.Contains(_topKey)) _itemStart = _position;
                    break;
                case '}':
                case ']':
                    if (c == '}' && _depth == 3 && _itemStart >= 0)
                    {
                        done.Add((_topKey!, _text.ToString(_itemStart, _position - _itemStart + 1)));
                        _itemStart = -1;
                    }
                    if (_depth > 0) _depth--;
                    break;
            }
        }
        return done;
    }
}
