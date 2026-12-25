// Compiled inside the existing Windows accessibility helper. Only an explicit
// hands-free email request invokes this probe. Body and attachment text never
// leave that process. The ordinary control map remains name-only.
module.exports = String.raw`
  static string Digest(string value) {
    using (var sha = SHA256.Create())
      return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-", "").ToLowerInvariant();
  }

  static string FieldText(AutomationElement field) {
    if (field.Current.IsPassword) throw new InvalidOperationException();
    object pattern;
    if (field.TryGetCurrentPattern(ValuePattern.Pattern, out pattern))
      return ((ValuePattern)pattern).Current.Value;
    if (field.TryGetCurrentPattern(TextPattern.Pattern, out pattern))
      return ((TextPattern)pattern).DocumentRange.GetText(-1);
    return null;
  }

  AutomationElement draftButton;
  public object DraftAt(int x, int y) {
    var result = Draft();
    if (result == null || draftButton == null ||
        !draftButton.Current.BoundingRectangle.Contains(new Point(x,y))) return null;
    var hit = Hit(x,y);
    if (hit == null || !Covers(hit,draftButton)) return null;
    return result;
  }

  public object Draft() {
    draftButton = null;
    var docType = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document);
    var docs = root.FindAll(TreeScope.Descendants, docType);
    AutomationElement doc = null;
    string url = null;
    foreach (AutomationElement candidate in docs) {
      if (candidate.Current.IsOffscreen || candidate.Current.IsPassword) continue;
      var value = candidate.GetCurrentPropertyValue(ValuePattern.ValueProperty, true) as string;
      if (value == null || !value.StartsWith("https://mail.google.com/mail/")) continue;
      var parent = walker.GetParent(candidate);
      while (parent != null && !Automation.Compare(parent, root)) {
        if (parent.Current.ControlType == ControlType.Document) return null;
        parent = walker.GetParent(parent);
      }
      if (parent == null || doc != null) return null;
      doc = candidate;
      url = value;
    }
    if (doc == null) return null;
    var buttons = doc.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
    AutomationElement send = null;
    foreach (AutomationElement button in buttons) {
      if (button.Current.IsOffscreen || !button.Current.IsEnabled) continue;
      string label = (button.Current.Name ?? "").Replace("\u202a","").Replace("\u202c","").Trim();
      if (label != "Send" && label != "Send (Ctrl-Enter)" && label != "Send (Ctrl+Enter)") continue;
      if (send != null) return null;
      send = button;
    }
    if (send == null) return null;
    var control = Read(send.GetUpdatedCache(cache));
    if (control == null || control.role != "button") return null;
    draftButton = send;
    // Even when only the button can be identified, keep the manual option.
    var manual = new { window, control };
    var dialog = walker.GetParent(send);
    while (dialog != null && !Automation.Compare(dialog, doc)) {
      if (dialog.Current.LocalizedControlType == "dialog" || dialog.Current.ControlType == ControlType.Window) break;
      dialog = walker.GetParent(dialog);
    }
    if (dialog == null || Automation.Compare(dialog, doc)) return manual;
    var addr = new System.Text.RegularExpressions.Regex(@"[a-zA-Z0-9._%+'-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}");
    var account = addr.Matches(root.Current.Name ?? "");
    if (account.Count != 1 || !(root.Current.Name ?? "").Contains(" - " + account[0].Value + " - ")) return manual;
    string sender = account[0].Value, subject = null, body = null;
    var to = new List<string>();
    var tree = new StringBuilder();
    var rows = new CacheRequest();
    rows.Add(AutomationElement.ControlTypeProperty);
    rows.Add(AutomationElement.NameProperty);
    rows.Add(AutomationElement.HelpTextProperty);
    rows.Add(AutomationElement.IsPasswordProperty);
    rows.Add(AutomationElement.LocalizedControlTypeProperty);
    AutomationElementCollection children;
    using (rows.Activate()) children = dialog.FindAll(TreeScope.Descendants, Condition.TrueCondition);
    if (children.Count > 600) return manual;
    foreach (AutomationElement e in children) {
      if (e.Cached.IsPassword) return manual;
      var type = e.Cached.ControlType;
      var name = e.Cached.Name ?? "";
      var help = e.Cached.HelpText ?? "";
      var role = e.Cached.LocalizedControlType ?? "";
      // File contents aren't available through UI Automation.
      if (name.IndexOf("Uploading",StringComparison.OrdinalIgnoreCase)>=0 ||
          name.StartsWith("Remove attachment",StringComparison.OrdinalIgnoreCase) ||
          name.StartsWith("Remove file",StringComparison.OrdinalIgnoreCase)) return manual;
      var value = "";
      bool field = Field(type) || role == "textbox";
      if (field) {
        value = FieldText(e);
        if (value == null) return manual;
        if (name == "Subject" || name == "Subject line") {
          if (subject != null) return manual;
          subject = value;
        } else if (name == "Message Body" || name == "Message body") {
          if (body != null) return manual;
          body = value;
        } else if (!String.IsNullOrWhiteSpace(value)) return manual;
      }
      // Recipient chips expose the address in their label or description.
      // Never infer an address from the subject or message text.
      if (body == null && subject == null && !field) {
        string text = name + " " + help;
        if (System.Text.RegularExpressions.Regex.IsMatch(text, @"(\+\s*\d+\b(?!@)|\d+ (more|others)\b|undisclosed recipients)", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return manual;
        if (name.StartsWith("From",StringComparison.OrdinalIgnoreCase)) {
          var from = addr.Matches(text);
          if (from.Count != 1) return manual;
          sender = from[0].Value;
        } else {
          bool chip = role == "option" || role == "listitem" || type == ControlType.ListItem;
          var matches = addr.Matches(text);
          if (chip && matches.Count == 0) return manual;
          if (matches.Count > 0) {
            // Require a recipient chip or an explicitly labelled recipient.
            bool label = System.Text.RegularExpressions.Regex.IsMatch(name, @"^(To|Cc|Bcc|Recipients?|Remove recipient)[: ]", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            if (!chip && !label && type != ControlType.Text) return manual;
            foreach (System.Text.RegularExpressions.Match email in matches) {
              if (!chip && !label && !to.Contains(email.Value)) return manual;
              if (!to.Contains(email.Value)) to.Add(email.Value);
            }
          }
        }
      }
      foreach (var s in new string[] {type.ProgrammaticName, role, name, help, value})
        tree.Append(s.Length).Append(':').Append(s);
    }
    if (to.Count == 0 || subject == null || body == null || String.IsNullOrWhiteSpace(body)) return manual;
    var identity = Identity(dialog, window);
    return new {window, control, sender, recipients=to.ToArray(), subject, identity,
                fingerprint=Digest(url + "\n" + sender + "\n" + tree.ToString())};
  }
`;
